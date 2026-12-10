import SwiftUI
import UIKit
import WidgetKit

// Song widget (Farbeat Pro): the newest song your partner sent in the last 7 days.
// Reads the keys written by CoupleWidgetActionsModule.setSong / setSongLocked (App Group group.app.farbeat).
// Design: Figma "Soundtrack · Song widget · states" (101:1470).
private let songGroup = "group.app.farbeat"
private let songArtFile = "song_art.jpg"
private let songDays: TimeInterval = 7 * 86_400

struct SongEntry: TimelineEntry {
  let date: Date
  let title: String
  let artist: String
  let note: String
  let sender: String
  let sentAt: Date?
  let art: UIImage?
  let locked: Bool
}

private func songHex(_ r: Double, _ g: Double, _ b: Double) -> Color { Color(red: r / 255, green: g / 255, blue: b / 255) }

/// "TODAY", "YESTERDAY" or the weekday, in the phone's calendar.
private func dayWord(_ sent: Date, now: Date) -> String {
  let cal = Calendar.current
  if cal.isDate(sent, inSameDayAs: now) { return "TODAY" }
  if let y = cal.date(byAdding: .day, value: -1, to: now), cal.isDate(sent, inSameDayAs: y) { return "YESTERDAY" }
  let f = DateFormatter()
  f.locale = Locale.current
  f.setLocalizedDateFormatFromTemplate("EEEE")
  return f.string(from: sent).uppercased()
}

struct SongProvider: TimelineProvider {
  private func current(at now: Date = Date()) -> SongEntry {
    let d = UserDefaults(suiteName: songGroup)
    if (d?.object(forKey: "song_locked") as? Bool) == true {
      return SongEntry(date: now, title: "", artist: "", note: "", sender: "", sentAt: nil, art: nil, locked: true)
    }
    let named = d?.string(forKey: "song_sender") ?? ""
    let sender = named.isEmpty ? (d?.string(forKey: "partnerName") ?? "") : named
    let at = d?.double(forKey: "song_at") ?? 0
    let sentAt: Date? = at > 0 ? Date(timeIntervalSince1970: at / 1000) : nil
    let title = d?.string(forKey: "song_title") ?? ""
    // Older than 7 days: back to the empty state even if the app has not run since.
    guard !title.isEmpty, let sent = sentAt, now.timeIntervalSince(sent) < songDays else {
      return SongEntry(date: now, title: "", artist: "", note: "", sender: sender, sentAt: nil, art: nil, locked: false)
    }
    var art: UIImage? = nil
    let want = d?.string(forKey: "song_art_url") ?? ""
    if !want.isEmpty, d?.string(forKey: "song_art_saved") == want,
       let f = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: songGroup)?.appendingPathComponent(songArtFile) {
      art = UIImage(contentsOfFile: f.path)
    }
    return SongEntry(date: now, title: title, artist: d?.string(forKey: "song_artist") ?? "", note: d?.string(forKey: "song_note") ?? "",
                     sender: sender, sentAt: sent, art: art, locked: false)
  }
  func placeholder(in context: Context) -> SongEntry {
    SongEntry(date: Date(), title: "Sunday Best", artist: "Surfaces", note: "", sender: "Mika", sentAt: Date(), art: nil, locked: false)
  }
  func getSnapshot(in context: Context, completion: @escaping (SongEntry) -> Void) { completion(current()) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<SongEntry>) -> Void) {
    // Re-render at the next two midnights (TODAY -> YESTERDAY -> weekday) and when the song passes 7 days.
    let now = Date()
    let first = current(at: now)
    var entries = [first]
    let cal = Calendar.current
    var times: [Date] = []
    if let m1 = cal.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0), matchingPolicy: .nextTime) {
      times.append(m1)
      if let m2 = cal.date(byAdding: .day, value: 1, to: m1) { times.append(m2) }
    }
    if let sent = first.sentAt { times.append(sent.addingTimeInterval(songDays)) }
    for t in times.sorted() where t > now { entries.append(current(at: t)) }
    let next = max(entries.last?.date ?? now, now).addingTimeInterval(6 * 3600)
    completion(Timeline(entries: entries, policy: .after(next)))
  }
}

struct SongEntryView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) private var scheme
  let entry: SongEntry

  private var dark: Bool { scheme == .dark }
  private var ink: Color { dark ? songHex(245, 236, 240) : songHex(59, 42, 47) }
  private var muted: Color { dark ? songHex(190, 176, 200) : songHex(122, 98, 104) }
  private var rose: Color { dark ? songHex(240, 170, 190) : songHex(166, 55, 89) }
  private var chip: Color { dark ? songHex(92, 79, 140) : songHex(227, 219, 247) }
  private var chipInk: Color { dark ? songHex(224, 217, 250) : songHex(110, 89, 176) }
  private var cream: Color { dark ? songHex(31, 26, 46) : songHex(250, 245, 242) }
  private var lavender: Color { dark ? songHex(62, 52, 96) : songHex(220, 203, 255) }
  private var who: String { entry.sender.isEmpty ? "your person" : entry.sender }
  private var hasSong: Bool { !entry.title.isEmpty && !entry.locked }

  private func nunito(_ weight: String, _ size: CGFloat) -> Font { .custom("Nunito-\(weight)", size: size, relativeTo: .body) }

  private func artwork(_ side: CGFloat?, radius: CGFloat) -> some View {
    Group {
      if let img = entry.art {
        Image(uiImage: img).resizable().aspectRatio(1, contentMode: .fill)
      } else {
        ZStack {
          (dark ? songHex(92, 79, 140) : songHex(236, 226, 255))
          Image(systemName: "music.note").font(.system(size: (side ?? 100) * 0.42, weight: .semibold)).foregroundStyle(chipInk)
        }
      }
    }
    .frame(width: side, height: side)
    .aspectRatio(1, contentMode: .fit)
    .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
    .accessibilityHidden(true)
  }

  private var lockCircle: some View {
    ZStack {
      Circle().fill(chip)
      Image(systemName: "lock.fill").font(.system(size: 18, weight: .semibold)).foregroundStyle(chipInk)
    }
    .frame(width: 44, height: 44)
  }

  private var openPill: some View {
    Text("Open Farbeat").font(nunito("Bold", 12)).foregroundStyle(chipInk)
      .padding(.horizontal, 12).padding(.vertical, 5)
      .background(Capsule().fill(chip.opacity(0.7)))
  }

  private var noteCircle: some View {
    ZStack {
      Circle().fill(dark ? songHex(92, 79, 140) : songHex(236, 226, 255))
      Image(systemName: "music.note").font(.system(size: family == .systemSmall ? 22 : 34, weight: .semibold)).foregroundStyle(chipInk)
    }
    .frame(width: family == .systemSmall ? 52 : 84, height: family == .systemSmall ? 52 : 84)
  }

  @ViewBuilder private var content: some View {
    if entry.locked {
      if family == .systemMedium {
        HStack(spacing: 14) {
          lockCircle
          VStack(alignment: .leading, spacing: 8) {
            Text("Songs on your Home Screen are part of Farbeat Pro").font(nunito("Regular", 15)).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
            openPill
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        VStack(spacing: 6) {
          lockCircle
          Text("Songs on your Home Screen are part of Farbeat Pro").font(nunito("Regular", 11)).foregroundStyle(ink)
            .multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.85)
          openPill
        }
      }
    } else if hasSong, let sent = entry.sentAt {
      if family == .systemMedium {
        HStack(spacing: 16) {
          artwork(nil, radius: 16)
          VStack(alignment: .leading, spacing: 2) {
            Text("\(dayWord(sent, now: entry.date)) · FROM \(who.uppercased())").font(nunito("ExtraBold", 11)).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.8)
            Text(entry.title).font(nunito("ExtraBold", 18)).foregroundStyle(ink).lineLimit(1)
            if !entry.artist.isEmpty { Text(entry.artist).font(nunito("Regular", 14)).foregroundStyle(ink).lineLimit(1) }
            if !entry.note.isEmpty {
              Text(entry.note).font(.custom("Caveat-Regular", size: 21, relativeTo: .body)).foregroundStyle(ink).lineLimit(2).padding(.top, 4)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        VStack(alignment: .leading, spacing: 1) {
          artwork(64, radius: 12)
          Spacer(minLength: 6)
          Text("FROM \(who.uppercased())").font(nunito("ExtraBold", 11)).foregroundStyle(rose).lineLimit(1).minimumScaleFactor(0.8)
          Text(entry.title).font(nunito("ExtraBold", 15)).foregroundStyle(ink).lineLimit(1)
          if !entry.artist.isEmpty { Text(entry.artist).font(nunito("Regular", 13)).foregroundStyle(muted).lineLimit(1) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      }
    } else {
      if family == .systemMedium {
        HStack(spacing: 18) {
          noteCircle
          VStack(alignment: .leading, spacing: 6) {
            Text("No song from \(who) this week").font(nunito("ExtraBold", 16)).foregroundStyle(ink).lineLimit(2)
            Text("Tap to send them one").font(nunito("Regular", 13)).foregroundStyle(muted)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        VStack(spacing: 6) {
          noteCircle
          Text("No song yet").font(nunito("ExtraBold", 13)).foregroundStyle(ink)
          Text("Tap to send \(who) one").font(nunito("Regular", 12)).foregroundStyle(muted).lineLimit(2).minimumScaleFactor(0.85)
        }
        .multilineTextAlignment(.center)
      }
    }
  }

  private var link: URL? {
    URL(string: entry.locked ? "farbeat://settings/pro" : hasSong ? "farbeat://soundtrack" : "farbeat://song-send")
  }

  var body: some View {
    content
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .widgetURL(link)
      .containerBackground(for: .widget) { hasSong && family == .systemMedium ? lavender : cream }
  }
}

struct SongWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SongWidget", provider: SongProvider()) { entry in
      if QuickHeartShared.signedOut { SignedOutWidgetView() } else { SongEntryView(entry: entry) } // R18-05
    }
    .configurationDisplayName("Song")
    .description("The latest song your partner sent you.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
