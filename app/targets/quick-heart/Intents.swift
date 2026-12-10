import AppIntents
import WidgetKit

/// Runs without launching the app (`openAppWhenRun` false). Used by the widget button, the iOS 18 control and Siri/Shortcuts.
/// R16-03: success says what happened (an empty dialog showed as a blank panel with only Done); failures say what to do next.
func quickHeartResult(_ outcome: QuickHeartShared.Outcome, action: String) -> some IntentResult & ProvidesDialog {
  let name = QuickHeartShared.partnerName
  switch outcome {
  case .ok: return .result(dialog: IntentDialog(stringLiteral: action == "tuck_in" ? "Tucked \(name) in" : "Heart sent to \(name)"))
  case .noCredentials, .rejected: return .result(dialog: IntentDialog(stringLiteral: QuickHeartShared.signedOut ? "Sign in to Farbeat first" : "Open Farbeat to set this up")) // R18-05
  case .rateLimited, .network: return .result(dialog: "That didn't send. Please try again.")
  }
}

struct SendHeartIntent: AppIntent {
  static var title: LocalizedStringResource = "Send a heart"
  static var description = IntentDescription("Let your partner know you're thinking of them.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    return quickHeartResult(await QuickHeartShared.send(action: "tap"), action: "tap")
  }
}

struct TuckInIntent: AppIntent {
  static var title: LocalizedStringResource = "Tuck in"
  static var description = IntentDescription("Say goodnight to your sleeping partner.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    return quickHeartResult(await QuickHeartShared.send(action: "tuck_in"), action: "tuck_in")
  }
}
