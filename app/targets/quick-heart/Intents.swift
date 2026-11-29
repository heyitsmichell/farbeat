import AppIntents
import WidgetKit

/// Runs without launching the app (`openAppWhenRun` false). Used by the widget button, the iOS 18 control and Siri/Shortcuts.
/// Success stays silent (empty dialog); failures say what to do next.
func quickHeartResult(_ outcome: QuickHeartShared.Outcome) -> some IntentResult & ProvidesDialog {
  switch outcome {
  case .ok: return .result(dialog: IntentDialog(stringLiteral: ""))
  case .noCredentials, .rejected: return .result(dialog: "Open Farbeat to set this up")
  case .rateLimited, .network: return .result(dialog: "That didn't send. Please try again.")
  }
}

struct SendHeartIntent: AppIntent {
  static var title: LocalizedStringResource = "Send a heart"
  static var description = IntentDescription("Let your partner know you're thinking of them.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    return quickHeartResult(await QuickHeartShared.send(action: "tap"))
  }
}

struct TuckInIntent: AppIntent {
  static var title: LocalizedStringResource = "Tuck in"
  static var description = IntentDescription("Say goodnight to your sleeping partner.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    return quickHeartResult(await QuickHeartShared.send(action: "tuck_in"))
  }
}

/// NOTE: App Shortcuts are only surfaced when the provider is in the app's own bundle. Ships here per
/// ADR-014; if Shortcuts does not list it on a device build, move this file into the app target
/// (or an AppIntentsPackage) - see README note in docs/PROGRESS.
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
