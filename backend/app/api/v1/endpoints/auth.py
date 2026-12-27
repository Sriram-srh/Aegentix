"""Authentication endpoints: register, login, logout, current user."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_optional_user, get_settings_dep
from app.core.config import Settings
from app.core.rate_limit import auth_rate_limit
from app.core.security import (
    clear_auth_cookies,
    create_access_token,
    generate_csrf_token,
    set_auth_cookies,
)
from app.models.user import User
from app.schemas.auth import (
    AuthResponse,
    LoginRequest,
    LogoutResponse,
    MeResponse,
    RegisterRequest,
)
from app.schemas.password_reset import (
    ChangePasswordRequest,
    ChangePasswordResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
)
from app.schemas.user import UserOut
from app.services import auth_service, password_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> UserOut:
    auth_rate_limit(request)
    user = auth_service.register_user(db, payload)
    return UserOut.model_validate(user)


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> AuthResponse:
    auth_rate_limit(request)
    user = auth_service.login_user(db, payload.username, payload.password)
    access_token, expires_in = create_access_token(
        user.id, settings, token_version=user.token_version
    )
    csrf_token = generate_csrf_token()
    set_auth_cookies(response, access_token, csrf_token, settings)
    return AuthResponse(
        user=UserOut.model_validate(user),
        csrf_token=csrf_token,
        expires_in=expires_in,
    )


@router.get("/me", response_model=MeResponse)
def me(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings_dep),
) -> MeResponse:
    method = getattr(request.state, "auth_method", None)
    csrf_token: str | None = None
    if method == "cookie":
        csrf_token = request.cookies.get(settings.csrf_cookie_name)
        if not csrf_token:
            # Self-heal a missing CSRF companion cookie for a valid cookie session.
            csrf_token = generate_csrf_token()
            response.set_cookie(
                key=settings.csrf_cookie_name,
                value=csrf_token,
                max_age=settings.access_token_expire_seconds,
                httponly=False,
                secure=settings.cookie_secure_effective,
                samesite=settings.cookie_samesite,
                path="/",
            )
    return MeResponse(
        user=UserOut.model_validate(current_user),
        csrf_token=csrf_token,
        auth_method=method,
    )


@router.post("/logout", response_model=LogoutResponse)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
    settings: Settings = Depends(get_settings_dep),
) -> LogoutResponse:
    if current_user is not None:
        auth_service.record_logout(db, current_user)
    clear_auth_cookies(response, settings)
    return LogoutResponse()


@router.post("/change-password", response_model=ChangePasswordResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> ChangePasswordResponse:
    auth_rate_limit(request)
    password_service.change_own_password(
        db,
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    clear_auth_cookies(response, settings)
    return ChangePasswordResponse()


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    auth_rate_limit(request)
    password_service.request_password_reset(
        db, identifier=payload.identifier, reason=payload.reason
    )
    return ForgotPasswordResponse()


@router.post("/reset-password", response_model=ResetPasswordResponse)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> ResetPasswordResponse:
    auth_rate_limit(request)
    password_service.complete_password_reset(
        db, raw_token=payload.token, new_password=payload.new_password
    )
    clear_auth_cookies(response, settings)
    return ResetPasswordResponse()
