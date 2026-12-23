// The states and filters of goals. Apart from the manager: Home and Mentor use them without the Goals module.

import { GOAL_ITEM_STATUSES, GOAL_STATUSES } from "./vaultFormat";

export const [STATUS_ACTIVE, STATUS_PAUSED, STATUS_DONE, STATUS_ARCHIVED] =
  GOAL_STATUSES;
export const [ITEM_TODO, ITEM_DOING, ITEM_DONE] = GOAL_ITEM_STATUSES;

export const FILTER_ACTIVE = "activas";
export const FILTER_PAUSED = "pausa";
export const FILTER_DONE = "completadas";
export const FILTER_OVERDUE = "vencidas";
export const FILTER_ARCHIVED = "archivadas";
export const FILTER_ALL = "todas";
