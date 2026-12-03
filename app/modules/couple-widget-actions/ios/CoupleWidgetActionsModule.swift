import ExpoModulesCore
import Foundation
import Security
import WidgetKit

// Must match targets/quick-heart/Shared.swift and the entitlements in app.config.ts.
private let appGroup = "group.app.farbeat"
private let keychainService = "app.farbeat.widget"
private let keychainTokenAccount = "widget_token"

struct CredentialsRecord: Record {
  @Field var token: String = ""
  @Field var supabaseUrl: String = ""
  @Field var partnerName: String = ""
}

struct QuickHeartStateRecord: Record {
  @Field var todayCount: Int = 0
  @Field var partnerSleeping: Bool = false
  @Field var tuckedIn: Bool = false
}

/// Shared keychain access group: `$(AppIdentifierPrefix)app.farbeat.shared`.
/// The prefix is read from the app's own entitlement at runtime via a probe item.
private func sharedAccessGroup() -> String? {
  let probe: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrAccount as String: "probe",
    kSecAttrService as String: "probe",
    kSecReturnAttributes as String: true,
  ]
  var result: AnyObject?
  var status = SecItemCopyMatching(probe as CFDictionary, &result)
  if status == errSecItemNotFound {
    let add: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrAccount as String: "probe",
      kSecAttrService as String: "probe",
      kSecReturnAttributes as String: true,
    ]
    status = SecItemAdd(add as CFDictionary, &result)
  }
  guard status == errSecSuccess, let attrs = result as? [String: Any], let group = attrs[kSecAttrAccessGroup as String] as? String else { return nil }
  // Only needed to learn the team prefix; do not leave the probe item behind.
  SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: "probe", kSecAttrService as String: "probe"] as CFDictionary)
  // group looks like "ABCDE12345.app.farbeat"; the prefix is everything before the first dot.
  guard let prefix = group.split(separator: ".").first else { return nil }
  return "\(prefix).app.farbeat.shared"
}

private func writeToken(_ token: String) -> Bool {
  guard let group = sharedAccessGroup() else { return false }
  let base: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: keychainService,
    kSecAttrAccount as String: keychainTokenAccount,
    kSecAttrAccessGroup as String: group,
  ]
  SecItemDelete(base as CFDictionary)
  var add = base
  add[kSecValueData as String] = Data(token.utf8)
  // Readable after first unlock so an App Intent can run while the phone is locked.
  add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly // no backup/iCloud migration of the widget token (ADR-015)
  return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
}

private func deleteToken() {
  guard let group = sharedAccessGroup() else { return }
  let q: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: keychainService,
    kSecAttrAccount as String: keychainTokenAccount,
    kSecAttrAccessGroup as String: group,
  ]
  SecItemDelete(q as CFDictionary)
}

private func reloadWidgets() {
  if #available(iOS 14.0, *) {
    WidgetCenter.shared.reloadTimelines(ofKind: "QuickHeart")
  }
  if #available(iOS 18.0, *) {
    ControlCenter.shared.reloadAllControls()
  }
}

private func reloadDoodleWidget() {
  WidgetCenter.shared.reloadTimelines(ofKind: "DoodleWidget")
}

public class CoupleWidgetActionsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CoupleWidgetActions")

    // Returns false when the keychain write failed (widget would then show "Open Farbeat to set this up").
    Function("setWidgetCredentials") { (c: CredentialsRecord) -> Bool in
      let ok = writeToken(c.token)
      if !ok { NSLog("[couple-widget-actions] widget token keychain write failed") }
      let d = UserDefaults(suiteName: appGroup)
      d?.set(c.supabaseUrl, forKey: "supabaseUrl")
      d?.set(c.partnerName, forKey: "partnerName")
      reloadWidgets()
      return ok
    }

    Function("clearWidgetCredentials") { () -> Void in
      deleteToken()
      if let d = UserDefaults(suiteName: appGroup) {
        for k in ["supabaseUrl", "partnerName", "todayCount", "partnerSleeping", "tuckedIn", "doodle_json", "doodle_caption", "doodle_sender", "doodle_at", "doodle_locked"] { d.removeObject(forKey: k) }
      }
      reloadWidgets()
      reloadDoodleWidget()
    }

    Function("setQuickHeartState") { (s: QuickHeartStateRecord) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      d?.set(s.todayCount, forKey: "todayCount")
      d?.set(s.partnerSleeping, forKey: "partnerSleeping")
      d?.set(s.tuckedIn, forKey: "tuckedIn")
      reloadWidgets()
    }

    // Latest doodle for the DoodleWidget. json = {"strokes":[...]} ('' for a photo doodle). Same JS name as Android.
    Function("setDoodle") { (json: String, caption: String, sender: String, createdAtMs: Double) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      d?.set(json, forKey: "doodle_json")
      d?.set(caption, forKey: "doodle_caption")
      d?.set(sender, forKey: "doodle_sender")
      d?.set(createdAtMs, forKey: "doodle_at")
      reloadDoodleWidget()
    }

    // Pro gate for the DoodleWidget. Locking also wipes the stored doodle so nothing leaks.
    Function("setDoodleLocked") { (locked: Bool) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      d?.set(locked, forKey: "doodle_locked")
      if locked {
        for k in ["doodle_json", "doodle_caption", "doodle_sender", "doodle_at"] { d?.removeObject(forKey: k) }
      }
      reloadDoodleWidget()
    }

    // Android 16+ only; iOS uses the Live Activity (ADR-011).
    Function("postVisitLiveUpdate") { (_ progress: Double, _ etaText: String, _ statusText: String, _ landsText: String) -> Bool in false }
    Function("cancelVisitLiveUpdate") { () -> Void in }
  }
}
