import Foundation
import Security
import WidgetKit

/// Shared between the widget views, App Intents and (by duplication of the constants) the app's
/// CoupleWidgetActions module. Token = scoped, revocable widget token (ADR-015); never the user session.
enum QuickHeartShared {
  static let appGroup = "group.app.farbeat"
  static let keychainService = "app.farbeat.widget"
  static let keychainTokenAccount = "widget_token"
  static let widgetKind = "QuickHeart"

  static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }

  /// SUPABASE_URL is written by the app into the shared App Group defaults.
  static var supabaseUrl: String? { defaults?.string(forKey: "supabaseUrl") }
  static var partnerName: String { defaults?.string(forKey: "partnerName") ?? "Your partner" }
  static var todayCount: Int { defaults?.integer(forKey: "todayCount") ?? 0 }
  static var partnerSleeping: Bool { defaults?.bool(forKey: "partnerSleeping") ?? false }
  static var tuckedIn: Bool { defaults?.bool(forKey: "tuckedIn") ?? false }
  /// R18-05: set by the app on Sign out (setWidgetsSignedOut), cleared on sign-in or new credentials.
  static var signedOut: Bool { defaults?.bool(forKey: "signedOut") ?? false }

  /// Reads the token from the keychain access groups this extension is entitled to
  /// (`$(AppIdentifierPrefix)app.farbeat.shared`).
  static func readToken() -> String? {
    let q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainTokenAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var out: AnyObject?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  /// Deletes the token the server refused, unless the app has stored a new one meanwhile.
  static func deleteToken(_ refused: String) {
    guard readToken() == refused else { return }
    let q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: keychainTokenAccount,
    ]
    SecItemDelete(q as CFDictionary)
  }

  static var isPaired: Bool { readToken() != nil && supabaseUrl != nil }

  /// The bearer token only ever goes over https; plain http is for local dev hosts (incl. the Android emulator alias).
  static func isAllowedScheme(_ url: URL) -> Bool {
    if url.scheme == "https" { return true }
    return url.scheme == "http" && ["localhost", "127.0.0.1", "10.0.2.2"].contains(url.host ?? "")
  }

  enum Outcome { case ok(todayCount: Int?), noCredentials, rejected, rateLimited, network }

  /// POST {SUPABASE_URL}/functions/v1/widget-action {action, client_id}. `client_id` makes retries idempotent.
  static func send(action: String) async -> Outcome {
    guard let token = readToken(), let base = supabaseUrl, let url = URL(string: base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/functions/v1/widget-action"), isAllowedScheme(url) else {
      return .noCredentials
    }
    var req = URLRequest(url: url, timeoutInterval: 10)
    req.httpMethod = "POST"
    req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let body: [String: Any] = ["action": action, "client_id": UUID().uuidString.lowercased()]
    req.httpBody = try? JSONSerialization.data(withJSONObject: body)
    do {
      let (data, resp) = try await URLSession.shared.data(for: req)
      let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
      switch status {
      case 200..<300:
        let count = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["today_count"] as? Int
        if action == "tap" {
          defaults?.set(count ?? (todayCount + 1), forKey: "todayCount")
        } else if action == "tuck_in" {
          defaults?.set(true, forKey: "tuckedIn")
        }
        WidgetCenter.shared.reloadTimelines(ofKind: widgetKind)
        return .ok(todayCount: count)
      case 401, 403:
        // Revoked or expired: show "not paired", whose tap opens the app to mint a new one.
        deleteToken(token)
        WidgetCenter.shared.reloadTimelines(ofKind: widgetKind)
        return .rejected
      case 429:
        return .rateLimited
      default:
        return .network
      }
    } catch {
      return .network
    }
  }
}

