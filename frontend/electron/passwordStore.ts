// Electron picks its Linux secret store from the desktop name: on GNOME and KDE it finds the
// keyring, anywhere else (Hyprland, sway, i3...) it falls back to plain text and safeStorage
// reports no encryption, so the AI key would be saved unencrypted. libsecret reaches any Secret
// Service (gnome-keyring, KeePassXC); without one Chromium falls back to plain text as before.

/** The `--password-store` value to add, or null to leave Electron's choice. */
export function linuxPasswordStore(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  hasSwitch: boolean,
): "gnome-libsecret" | null {
  if (platform !== "linux" || hasSwitch) return null;
  if (/kde/i.test(env.XDG_CURRENT_DESKTOP ?? "")) return null;
  return "gnome-libsecret";
}
