# AEGENTIX Performance Report

**Baseline:** commit `c263d9a`; measured 2026-12-27 on the native QA stack.
**Environment:** Windows host, 12th Gen Intel Core i3-1215U (CPU-only), 8 GB RAM (7,863 MB usable); QA backend `uvicorn` single worker on `127.0.0.1:8000` against PostgreSQL 17.6 (`127.0.0.1:55432`, database `aegentix_qa`); Vite dev server on `5173`; Ollama 0.40.19 `qwen3:4b` (`LLM_REASONING=false`, `LLM_MAX_TOKENS=4096`); backend and Ollama share CPU/RAM with the QA harness, Vite and PostgreSQL. No Docker/container overhead, no Redis.
**Method:** in-process asynchronous HTTP benchmark (`httpx`) via `.local/qa/perf_qa.py`, aggregated into `evidence/performance_qa.json`.
- Health: 200 `GET /api/v1/health` requests per scenario at concurrency 1, 5 and 10.
- Mixed: 100 requests per scenario at concurrency 1, 5 and 10 across authenticated endpoints (login, `/auth/me`, dashboard summary, executions, tools, approvals, audit logs as admin, settings, health) using role-appropriate sessions. Before each mixed scenario the QA backend was restarted with `-KeepDb` (fresh random JWT secret, in-memory rate limiter reset) and the harness logged in fresh accounts to avoid HTTP 429 interference and stale tokens.
- Resource sampler: CPU/RAM sampled through the QA window (1,572 samples, 03:34:36–04:34:17 UTC).

## 1. HTTP throughput and latency

All scenarios returned **HTTP 200 for every request (0 errors)**.

| Case | Scenario | Requests | OK | VUs | Wall | Throughput | Avg | p50 | p95 | p99 | Max |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| PERF-01 | Health | 200 | 200 | 1 | 1.688 s | 118.5 rps | 5.27 ms | 5.11 ms | 6.72 ms | 7.35 ms | 20.89 ms |
| PERF-02 | Health | 200 | 200 | 5 | 2.182 s | 91.7 rps | 12.71 ms | 11.21 ms | 16.62 ms | 68.89 ms | 79.18 ms |
| PERF-03 | Health | 200 | 200 | 10 | 3.684 s | 54.3 rps | 26.33 ms | 25.51 ms | 40.52 ms | 83.76 ms | 84.38 ms |
| PERF-04 | Mixed authenticated | 100 | 100 | 1 | 1.760 s | 56.8 rps | 10.55 ms | 9.67 ms | 19.81 ms | 20.68 ms | 21.17 ms |
| PERF-05 | Mixed authenticated | 100 | 100 | 5 | 2.500 s | 40.0 rps | 41.72 ms | 34.0 ms | 70.53 ms | 186.11 ms | 205.46 ms |
| PERF-06 | Mixed authenticated | 100 | 100 | 10 | 3.791 s | 26.4 rps | 85.59 ms | 69.9 ms | 207.82 ms | 247.69 ms | 320.57 ms |

Additional observations from the raw runs:
- Login (Argon2id verification) at 1 VU: **217.05 ms**; at 10 VUs the login flow averaged **165.55 ms** in the mixed scenario (dominated by password hashing cost ~100–200 ms; expected and desirable for Argon2id).
- Slowest mixed endpoint at 10 VUs: **`GET /dashboard/summary`**, average **107.45 ms** (role-scoped aggregate count queries).
- Health latency grows roughly linearly with concurrency (avg 5.3 → 12.7 → 26.3 ms at 1/5/10 VUs) and throughput drops from 118.5 to 54.3 rps — consistent with a single Python worker sharing a 2-core/6-thread low-power CPU with other processes at the time of measurement (the sampler shows the host was busy overall).
- At 10 VUs the mixed workload p95 is 207.8 ms and max 320.6 ms; no timeouts or 5xx occurred. This is acceptable for a single-user/local demo and small internal pilot on this hardware, not for high-concurrency production without a stronger host and multiple workers.

## 2. Real local-LLM turn latency

Each real agent turn blocks the HTTP request while the CPU-only model generates and may call tools across iterations. Measured turns (LLM-01..04, LLM-06..08 plus the browser chat turn execution 9; LLM-05 excluded because it was interrupted mid-turn and stayed `RUNNING`):

| Metric | Value |
|---|---:|
| Turns measured | 8 |
| Min | 97.898 s (delete pause, LLM-08) |
| Max | 393.777 s (knowledge search, LLM-07) |
| Average | 223.44 s |
| p50 | 213.32 s |
| p95 | 393.78 s |
| Total | 1,787.534 s |

Per-turn durations: 318.384 s (viewer search, 1 tool call), 106.742 s (viewer create blocked, 0 tools), 202.261 s (operator create, 1 call), 224.718 s (operator search, 1 call), 268.953 s (missing record, 1 failed call), 393.777 s (knowledge, 3 duplicate calls), 97.898 s (delete pause, 0 tool calls before interrupt), 175.138 s (browser knowledge chat).

Interpretation:
- Even simple single-tool turns take 100–320 s; LLM-07 reached 394 s because the model repeated the same tool call three times (BUG-09), adding roughly two extra model iterations. Fixing duplicate calls should cut such turns toward ~130–200 s and reduce CPU burn.
- The visible latency is dominated by local CPU inference, not the API layer: guardrail-blocked requests return in ~0.04 s (execution 13/14) and the health endpoint serves in milliseconds.
- No streaming (LIM-10): the browser waits for the full turn; the Vite proxy/backend request must stay open for up to ~6.5 minutes.

## 3. Human approval lifecycle wall time

| Execution | Flow | Start (local UTC+5:30) | Completed | Wall including human pause | Tool rows |
|---|---|---|---:|---:|---:|
| 8 | Delete record 1 → pending → admin approves in UI → execute → complete | 09:42:22.730 | 09:48:34.976 | **372.246 s** | 1 |
| 10 | Delete record 2 → pending → admin rejects in UI → rejected | 09:52:59.705 | 09:58:03.276 | **303.571 s** | 0 |

The wall times include the initial model turn to pause (~98 s for execution 8), QA verification time before the UI decision, and the resumed/finalized model turn after the decision. Approval resume itself completed quickly (the post-decision tool execution + finalization is part of the remaining wall time; no additional LLM-heavy step was needed for the single delete). The pending approval TTL is 30 minutes; both decisions occurred well within it.

## 4. System resources during QA

| Metric | Value |
|---|---:|
| Samples | 1,572 (1 sample/minute, 03:34:36–04:34:17 UTC) |
| CPU average | 75.1% |
| CPU p95 | 97.2% |
| CPU max | 100.0% |
| Samples with CPU ≥ 70% ("busy") | 846 |
| Busy-sample CPU average | 90.9% |
| RAM total | 7,863 MB |
| RAM used average | 7,231 MB (92.0%) |
| RAM used max | 7,863 MB (100.0%) |
| Busy-sample RAM max | 7,863 MB (100.0%) |

The host was near saturation for most of the hour: Ollama loading `qwen3:4b` (2.5 GB) plus the backend, PostgreSQL, Vite, browser and QA harness exceeded physical RAM at times (paging likely contributed to turn latency). This is a hardware capacity limit, not an application memory leak identified during the run; it does mean latency numbers are pessimistic relative to a host with more RAM/GPU.

## 5. Rate limiting, timeouts and correctness under load

- **Rate limits observed in QA:** auth endpoints 20/min/IP, agent 30/min/user, approvals 30/min/user, admin/tool endpoints 120/min/user (single-process in-memory sliding window, LIM-02). Mixed scenarios were kept below per-user limits by restarting with `-KeepDb` before each scenario and staying at ≤100 requests per run. Auth throttling was verified separately (`AUTH-10`, HTTP 429 with `Retry-After`).
- **Tool timeout (PERF-07, BUG-01):** `TOOL_TIMEOUT_SECONDS` (default 10 s) is displayed in settings but not enforced in the executor. No slow tool was observed (all six tools are short DB operations), so no production latency impact was measured; however there is no enforced upper bound on a tool call.
- **Body cap under chunked encoding (BUG-06):** a chunked ~1.2 MB request was fully buffered and parsed (422) instead of 413; this matters under abuse, not in the normal benchmark.
- **Concurrency correctness:** backend tests cover concurrent idempotent tool execution/duplicate approval (`HITL-05`, `test_approvals.py`); live perf runs were read-heavy and sequential per scenario. No concurrency errors appeared.

## 6. Bottleneck analysis

1. **Local LLM inference on CPU-only 8 GB host (dominant):** 98–394 s per turn, ~90–100% CPU and RAM near 100% during generation. Only one or two such turns can run before the host is saturated. Remedy: stronger host/GPU (e.g., quantized 7B/8B on GPU or a smaller 1–3B model for demos with streaming), or a hosted LLM provider behind the configurable interface.
2. **Single backend worker:** limits HTTP throughput (health 54 rps at 10 VUs) and shares CPU with Ollama. Remedy: multiple uvicorn workers/gunicorn with a shared Redis rate limiter and DB pool sized accordingly; do not run CPU Ollama on the same box as the API for load tests.
3. **Synchronous long-running agent requests with no streaming:** ties up a worker/connection for minutes (LIM-10). Remedy: background execution with polling/SSE, or stream tokens.
4. **Duplicate model tool loops (BUG-09):** adds whole inference iterations and side effects on small models; fix at orchestration/executor level.
5. **Dashboard aggregate at concurrency:** slowest mixed endpoint (107 ms avg at 10 VUs); acceptable now, add indexes/caching if execution/audit volume grows.
6. **Argon2id hashing:** ~0.17–0.22 s per login is intentional security cost; do not lower parameters to improve login benchmarks on this class of host.

## 7. Performance acceptance assessment

| Workload | Observation | Verdict |
|---|---|---|
| Single-user API browsing / dashboard | p95 ~20 ms at low concurrency, all 200 OK | Good on baseline hardware |
| Small authenticated team (≤5–10 concurrent API users) | p95 70–208 ms, no errors | Acceptable on baseline hardware; dashboard summary is the slowest endpoint |
| Interactive local agent chat | 98–394 s per turn, no streaming | **Poor UX on this CPU-only host**; usable only for demonstration/patient internal use |
| Concurrent/multi-user agent usage | Not achievable on this hardware (CPU/RAM saturation) | Not verified / requires stronger host or async execution model |
| Tool timeout guarantee | Not enforced (BUG-01) | Control gap; low current impact |

**Conclusion:** The API layer performs well for a single-worker deployment on low-power hardware and shows no errors or leaks under the tested loads. The dominant performance constraint is CPU-only local LLM inference combined with 8 GB RAM and single-worker synchronous execution. Performance is adequate for **development demo / small internal testing** with one agent turn at a time, not for production or concurrent agent workloads. Re-benchmark after BUG-09/BUG-10 fixes and on deployment-class hardware; add streaming/background execution before multi-user exposure.
