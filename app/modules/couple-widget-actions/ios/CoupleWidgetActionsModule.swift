import ExpoModulesCore
import Foundation
import Security
import UIKit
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

struct SongRecord: Record {
  @Field var title: String = ""
  @Field var artist: String = ""
  @Field var note: String = ""
  @Field var sender: String = ""
  @Field var sentAtMs: Double = 0
  @Field var artUrl: String = ""
}

// Song widget artwork: downloaded here (widgets cannot load remote images), squared to 300 px, kept in the App Group.
// Must match targets/quick-heart/SongWidget.swift.
private let songArtFile = "song_art.jpg"
private let songKeys = ["song_title", "song_artist", "song_note", "song_sender", "song_at", "song_art_url", "song_art_saved"]

private func groupFile(_ name: String) -> URL? {
  FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?.appendingPathComponent(name)
}

/// Same hosts as songs.allowedArt (Spotify, Apple Music, YouTube image CDNs), https only.
private func allowedArt(_ s: String) -> URL? {
  guard !s.isEmpty, s.count <= 500, let u = URL(string: s), u.scheme == "https", let h = u.host?.lowercased() else { return nil }
  let hosts = ["^i\\.scdn\\.co$", "^[a-z0-9-]+\\.spotifycdn\\.com$", "^is[0-9]+-ssl\\.mzstatic\\.com$", "^i[0-9]?\\.ytimg\\.com$"]
  return hosts.contains { h.range(of: $0, options: .regularExpression) != nil } ? u : nil
}

private func removeSongArt(_ d: UserDefaults?) {
  if let f = groupFile(songArtFile) { try? FileManager.default.removeItem(at: f) }
  d?.removeObject(forKey: "song_art_saved")
}

private func reloadSongWidget() {
  WidgetCenter.shared.reloadTimelines(ofKind: "SongWidget")
}

private func downloadSongArt(_ url: URL) {
  let key = url.absoluteString
  URLSession.shared.dataTask(with: url) { data, resp, _ in
    guard let data, data.count < 5_000_000, (resp as? HTTPURLResponse)?.statusCode == 200,
          let img = UIImage(data: data), img.size.width > 0, img.size.height > 0, let file = groupFile(songArtFile) else { return }
    let side: CGFloat = 300
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = 1
    let square = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: fmt).image { _ in
      let k = max(side / img.size.width, side / img.size.height) // aspect fill, centred crop
      let w = img.size.width * k, h = img.size.height * k
      img.draw(in: CGRect(x: (side - w) / 2, y: (side - h) / 2, width: w, height: h))
    }
    guard let jpg = square.jpegData(compressionQuality: 0.85) else { return }
    let d = UserDefaults(suiteName: appGroup)
    // Drop the result if the song changed or the widget was locked while downloading.
    guard d?.string(forKey: "song_art_url") == key, d?.bool(forKey: "song_locked") != true else { return }
    do { try jpg.write(to: file, options: .atomic) } catch { return }
    d?.set(key, forKey: "song_art_saved")
    reloadSongWidget()
  }.resume()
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

// Only "not found" means no token: a locked phone or any other error must not make the app mint again.
private func hasToken() -> Bool {
  guard let group = sharedAccessGroup() else { return true }
  let q: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: keychainService,
    kSecAttrAccount as String: keychainTokenAccount,
    kSecAttrAccessGroup as String: group,
  ]
  return SecItemCopyMatching(q as CFDictionary, nil) != errSecItemNotFound
}

private func reloadWidgets() {
  if #available(iOS 14.0, *) {
    WidgetCenter.shared.reloadTimelines(ofKind: "QuickHeart")
  }
  if #available(iOS 18.0, *) {
    ControlCenter.shared.reloadAllControls()
  }
}

// Must match targets/quick-heart/DistanceWidget.swift.
private let distanceKey = "distance_json"

private func reloadDistanceWidget() {
  WidgetCenter.shared.reloadTimelines(ofKind: "DistanceWidget")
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
      d?.removeObject(forKey: "signedOut") // R18-05
      reloadWidgets()
      // Without a list the distance widget says "pair up" or "open Farbeat": redraw it.
      if d?.string(forKey: distanceKey) == nil { reloadDistanceWidget() }
      return ok
    }

    Function("hasWidgetToken") { () -> Bool in hasToken() }

    // R18-05: true = wipe everything (as clearWidgetCredentials) and show the signed-out state (Figma 154:147); false = normal states.
    Function("setWidgetsSignedOut") { (signedOut: Bool) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      if signedOut {
        deleteToken()
        for k in ["supabaseUrl", "partnerName", "todayCount", "partnerSleeping", "tuckedIn", "doodle_json", "doodle_caption", "doodle_sender", "doodle_at", "doodle_locked", "song_locked"] + songKeys { d?.removeObject(forKey: k) }
        removeSongArt(d)
        d?.removeObject(forKey: distanceKey)
        d?.set(true, forKey: "signedOut")
      } else {
        d?.removeObject(forKey: "signedOut")
      }
      reloadWidgets()
      reloadDoodleWidget()
      reloadSongWidget()
      reloadDistanceWidget()
    }

    Function("clearWidgetCredentials") { () -> Void in
      deleteToken()
      if let d = UserDefaults(suiteName: appGroup) {
        for k in ["supabaseUrl", "partnerName", "todayCount", "partnerSleeping", "tuckedIn", "doodle_json", "doodle_caption", "doodle_sender", "doodle_at", "doodle_locked", "song_locked"] + songKeys { d.removeObject(forKey: k) }
      }
      removeSongArt(UserDefaults(suiteName: appGroup))
      UserDefaults(suiteName: appGroup)?.removeObject(forKey: distanceKey)
      reloadWidgets()
      reloadDoodleWidget()
      reloadSongWidget()
      reloadDistanceWidget()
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

    // Song widget. title '' = empty state. Ignored while locked, so a background refresh can never unlock it.
    Function("setSong") { (s: SongRecord) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      if d?.bool(forKey: "song_locked") == true { return }
      d?.set(s.title, forKey: "song_title")
      d?.set(s.artist, forKey: "song_artist")
      d?.set(s.note, forKey: "song_note")
      if !s.sender.isEmpty || s.title.isEmpty { d?.set(s.sender, forKey: "song_sender") }
      d?.set(s.sentAtMs, forKey: "song_at")
      let art = s.title.isEmpty ? nil : allowedArt(s.artUrl)
      d?.set(art?.absoluteString ?? "", forKey: "song_art_url")
      if let art {
        if d?.string(forKey: "song_art_saved") != art.absoluteString {
          removeSongArt(d) // never show the previous cover next to a new song
          downloadSongArt(art)
        }
      } else {
        removeSongArt(d)
      }
      reloadSongWidget()
    }

    // Pro gate for the song widget. Locking also wipes the stored song and artwork.
    Function("setSongLocked") { (locked: Bool) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      d?.set(locked, forKey: "song_locked")
      if locked {
        for k in songKeys { d?.removeObject(forKey: k) }
        removeSongArt(d)
      }
      reloadSongWidget()
    }

    // Distance widget: the ready-made list of pictures. Ignored while signed out; only a changed list redraws.
    Function("setDistance") { (json: String) -> Void in
      let d = UserDefaults(suiteName: appGroup)
      if d?.bool(forKey: "signedOut") == true || d?.string(forKey: distanceKey) == json { return }
      d?.set(json, forKey: distanceKey)
      reloadDistanceWidget()
    }

    // How many distance widgets are on the Home or Lock Screen.
    AsyncFunction("distanceWidgetCount") { (promise: Promise) in
      WidgetCenter.shared.getCurrentConfigurations { result in
        // nil = the system couldn't list them: unknown, not zero.
        let count = (try? result.get()).map { all in all.filter { $0.kind == "DistanceWidget" }.count }
        promise.resolve(count)
      }
    }

    // Android 16+ only; iOS uses the Live Activity (ADR-011).
    Function("postVisitLiveUpdate") { (_ progress: Double, _ etaText: String, _ statusText: String, _ landsText: String) -> Bool in false }
    Function("cancelVisitLiveUpdate") { () -> Void in }
  }
}
