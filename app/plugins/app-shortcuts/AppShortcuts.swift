import AppIntents

/// App Shortcuts are only surfaced when the provider is in the app target (QA-I10), so this file is added to the
/// app target by plugins/withAppShortcuts.js together with copies of Intents.swift and Shared.swift (same behaviour).
struct QuickHeartShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: SendHeartIntent(),
      phrases: ["Send a heart in \(.applicationName)", "Send a heart with \(.applicationName)"],
      shortTitle: "Send a heart",
      systemImageName: "heart.fill"
    )
    AppShortcut(
      intent: TuckInIntent(),
      phrases: ["Tuck in my partner in \(.applicationName)"],
      shortTitle: "Tuck in",
      systemImageName: "moon.stars.fill"
    )
  }
}
