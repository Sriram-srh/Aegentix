/** Tool registry contracts (mirrors backend/app/schemas/tool.py). */

import type { RiskLevel } from './approval';

export type ToolCategory = 'READ' | 'CREATE' | 'UPDATE' | 'DELETE';

export interface ToolOut {
  id: number;
  tool_name: string;
  description: string;
  required_permission: string;
  risk_level: RiskLevel;
  category: ToolCategory;
  requires_approval: boolean;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface ToolUpdateRequest {
  is_enabled: boolean;
}
