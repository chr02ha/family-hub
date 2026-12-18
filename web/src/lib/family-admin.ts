// Admin-side types and presets for the family editors.
import { api } from './api';

export interface Member {
  id: number;
  name: string;
  role: 'parent' | 'child';
  age: number | null;
  color: string;
  avatar: string;
  ui_mode: 'auto' | 'simple' | 'standard';
}
export interface Chore {
  id: number;
  title: string;
  icon: string;
  points: number;
  part_of_day: 'morning' | 'afternoon' | 'evening' | 'anytime';
  weekdays: number;
  assign_mode: 'single' | 'any_of' | 'each_of' | 'rotation';
  rotation_period: 'daily' | 'weekly' | null;
  requires_approval: boolean;
  active: boolean;
  assignees: number[];
}
export interface Reward {
  id: number;
  member_id: number;
  title: string;
  icon: string;
  cost: number;
  recurring: boolean;
  action: 'celebrate' | 'scene';
  scene_entity: string | null;
  active: boolean;
  reached: boolean;
}
export interface FamilyData {
  members: Member[];
  chores: Chore[];
  rewards: Reward[];
}

export const loadFamilyAdmin = (): Promise<FamilyData> => api<FamilyData>('/admin/family');

// Preset pickers: everything except names/titles can be chosen by touch (no keyboard on the kiosk).
export const COLORS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
export const AVATARS = ['🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐧', '🐢', '🦉', '🐝', '🌷', '🌻', '⭐', '🚀', '⚽', '🎸'];
export const CHORE_ICONS = ['🛏️', '🪥', '🧹', '🍽️', '🗑️', '📚', '🎒', '👕', '🧸', '🐶', '🐱', '🌱', '🚿', '🥛', '🧺', '🚲', '🎹', '🧽', '🛒', '🍳'];
export const REWARD_ICONS = ['🎬', '🍦', '🎮', '🍕', '🎨', '⚽', '🏊', '📖', '🧁', '🎁', '🛝', '🎡', '🍿', '🎳', '🧩', '🏕️'];
export const POINT_TIERS = [1, 2, 3, 5];
export const PARTS = ['morning', 'afternoon', 'evening', 'anytime'] as const;
export const MODES = ['single', 'any_of', 'each_of', 'rotation'] as const;
/** Display order Monday..Sunday -> bit index (0 = Sunday). */
export const WEEK_BITS = [1, 2, 3, 4, 5, 6, 0];
