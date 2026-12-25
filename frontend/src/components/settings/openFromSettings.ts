import { useApp, type ModuleId } from "../../store/app";
import { useSettingsDialog } from "../../store/panelToggles";

/** Closes Settings and goes to a module. */
export function openFromSettings(module: ModuleId): void {
  useSettingsDialog.getState().set(false);
  useApp.getState().setModule(module);
}
