import SwiftUI
import WidgetKit

// Reads the keys written by CoupleWidgetActionsModule.setDoodle (App Group group.app.farbeat).
private let doodleGroup = "group.app.farbeat"

struct DoodleStroke {
  let color: Color
  let width: CGFloat
  let points: [CGPoint]
}

struct DoodleEntry: TimelineEntry {
  let date: Date
  let strokes: [DoodleStroke]
  let hasPhoto: Bool
  let caption: String
  let sender: String
  let sentAt: Date?
  let agoText: String
  let locked: Bool
}

// Coarse, non-live time label so the footer never truncates.
private func coarseAgo(from sent: Date, now: Date) -> String {
  let secs = max(0, Int(now.timeIntervalSince(sent)))
  if secs < 60 { return "just now" }
  let mins = secs / 60
  if mins < 60 { return "\(mins)m ago" }
  let hours = mins / 60
  if hours < 24 { return "\(hours)h ago" }
  let days = hours / 24
  if days == 1 { return "yesterday" }
  return "\(days)d ago"
}

private func hex(_ r: Double, _ g: Double, _ b: Double) -> Color {
  Color(red: r / 255.0, green: g / 255.0, blue: b / 255.0)
}

// Same palette as Android DoodleRenderer.
private let doodleFallback = hex(0x3B, 0x2A, 0x2F)
private let doodlePalette: [String: Color] = [
  "rose": hex(0xC2, 0x45, 0x6A),
  "blush": hex(0x3B, 0x2A, 0x2F),
  "lavender": hex(0x8F, 0x7C, 0xC9),
  "sky": hex(0x5C, 0x8F, 0xC2),
  "butter": hex(0xE3, 0xB2, 0x3C),
  "mint": hex(0x4E, 0x9A, 0x7A),
]

private func parseStrokes(_ json: String) -> [DoodleStroke] {
  guard !json.isEmpty,
        let data = json.data(using: .utf8),
        let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let raw = root["strokes"] as? [[String: Any]] else { return [] }
  var out: [DoodleStroke] = []
  for s in raw {
    guard let pts = s["points"] as? [[Double]], !pts.isEmpty else { continue }
    let name = (s["color"] as? String) ?? ""
    let w = (s["width"] as? Double) ?? 4
    let points: [CGPoint] = pts.compactMap { $0.count >= 2 ? CGPoint(x: $0[0], y: $0[1]) : nil }
    if points.isEmpty { continue }
    out.append(DoodleStroke(color: doodlePalette[name] ?? doodleFallback, width: CGFloat(w), points: points))
  }
  return out
}

struct DoodleProvider: TimelineProvider {
  private func current(at now: Date = Date()) -> DoodleEntry {
    let d = UserDefaults(suiteName: doodleGroup)
    let json = d?.string(forKey: "doodle_json") ?? ""
    let at = d?.double(forKey: "doodle_at") ?? 0
    let named = d?.string(forKey: "doodle_sender") ?? ""
    let sender = named.isEmpty ? (d?.string(forKey: "partnerName") ?? "") : named
    let sentAt: Date? = at > 0 ? Date(timeIntervalSince1970: at / 1000) : nil
    // doodle_locked missing: unlocked (the existing empty state shows when there is no doodle data).
    let locked = (d?.object(forKey: "doodle_locked") as? Bool) ?? false
    if locked {
      return DoodleEntry(date: now, strokes: [], hasPhoto: false, caption: "", sender: "", sentAt: nil, agoText: "", locked: true)
    }
    return DoodleEntry(
      date: now,
      strokes: parseStrokes(json),
      hasPhoto: json.isEmpty && at > 0,
      caption: d?.string(forKey: "doodle_caption") ?? "",
      sender: sender,
      sentAt: sentAt,
      agoText: sentAt.map { coarseAgo(from: $0, now: now) } ?? "",
      locked: false
    )
  }
  func placeholder(in context: Context) -> DoodleEntry {
    DoodleEntry(date: Date(), strokes: [], hasPhoto: false, caption: "", sender: "", sentAt: nil, agoText: "", locked: false)
  }
  func getSnapshot(in context: Context, completion: @escaping (DoodleEntry) -> Void) { completion(current()) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<DoodleEntry>) -> Void) {
    // The app reloads this on every new doodle. While the doodle is recent, add entries at
    // +1 min, +5 min, +15 min and +1 h so the coarse time stays right; otherwise refresh every 30 min.
    let now = Date()
    let first = current(at: now)
    var entries: [DoodleEntry] = [first]
    if let sent = first.sentAt {
      for offset in [60.0, 300.0, 900.0, 3600.0] {
        let when = sent.addingTimeInterval(offset)
        if when > now { entries.append(current(at: when)) }
      }
    }
    let next = max(entries.last?.date ?? now, now).addingTimeInterval(1800)
    completion(Timeline(entries: entries, policy: .after(next)))
  }
}

struct DoodleCanvas: View {
  let strokes: [DoodleStroke]
  var body: some View {
    GeometryReader { geo in
      let side = min(geo.size.width, geo.size.height)
      ZStack {
        RoundedRectangle(cornerRadius: 10).fill(Color(red: 1.0, green: 0.992, blue: 0.976))
        ForEach(0..<strokes.count, id: \.self) { i in
          DoodleStrokeShape(stroke: strokes[i], side: side)
        }
      }
      .frame(width: side, height: side)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

struct DoodleStrokeShape: View {
  let stroke: DoodleStroke
  let side: CGFloat
  var body: some View {
    Path { p in
      for (k, pt) in stroke.points.enumerated() {
        let q = CGPoint(x: pt.x * side, y: pt.y * side)
        if k == 0 { p.move(to: q) } else { p.addLine(to: q) }
      }
      if stroke.points.count == 1 {
        let pt = stroke.points[0]
        p.addLine(to: CGPoint(x: pt.x * side + 0.1, y: pt.y * side))
      }
    }
    .stroke(stroke.color, style: StrokeStyle(lineWidth: max(1, stroke.width * side / 320.0), lineCap: .round, lineJoin: .round))
  }
}

struct DoodleEntryView: View {
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) private var scheme
  let entry: DoodleEntry

  private var dark: Bool { scheme == .dark }
  private var who: String { entry.sender.isEmpty ? "They" : entry.sender }

  private var captionText: some View {
    Text(entry.caption)
      .font(.custom("Caveat-Regular", size: 15, relativeTo: .caption))
      .lineLimit(family == .systemSmall ? 1 : 3)
  }

  private var footerText: some View {
    Text("\(entry.sender.isEmpty ? "They" : entry.sender) · \(entry.agoText)")
      .font(.custom("Nunito-Bold", size: 11, relativeTo: .caption2)).foregroundStyle(.secondary)
      .lineLimit(1).minimumScaleFactor(0.8)
  }

  private var lockInk: Color { dark ? Color(red: 245 / 255, green: 236 / 255, blue: 240 / 255) : Color(red: 59 / 255, green: 42 / 255, blue: 47 / 255) }
  private func lockNunito(_ size: CGFloat) -> Font { .custom("Nunito-Regular", size: size, relativeTo: .body) }

  private var lockCircle: some View {
    ZStack {
      Circle().fill(dark ? Color(red: 0.36, green: 0.31, blue: 0.55) : Color(red: 0.89, green: 0.86, blue: 0.97))
      Image(systemName: "lock.fill").font(.system(size: 18, weight: .semibold))
        .foregroundStyle(dark ? Color(red: 0.88, green: 0.85, blue: 0.98) : Color(red: 0.43, green: 0.35, blue: 0.69))
    }
    .frame(width: 44, height: 44)
  }

  private var openPill: some View {
    Text("Open Farbeat")
      .font(.system(size: 12, weight: .semibold))
      .foregroundStyle(dark ? Color(red: 0.88, green: 0.85, blue: 0.98) : Color(red: 0.43, green: 0.35, blue: 0.69))
      .padding(.horizontal, 12).padding(.vertical, 5)
      .background(Capsule().fill(dark ? Color(red: 0.36, green: 0.31, blue: 0.55).opacity(0.6) : Color(red: 0.89, green: 0.86, blue: 0.97).opacity(0.7)))
  }

  private var lockedView: some View {
    Group {
      if family == .systemMedium {
        HStack(spacing: 14) {
          lockCircle
          VStack(alignment: .leading, spacing: 8) {
            Text("Doodles on your Home Screen are part of Farbeat Pro").font(lockNunito(15)).foregroundStyle(lockInk).fixedSize(horizontal: false, vertical: true)
            openPill
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        VStack(spacing: 6) {
          lockCircle
          Text("Doodles on your Home Screen are part of Farbeat Pro").font(lockNunito(11)).foregroundStyle(lockInk).multilineTextAlignment(.center).lineLimit(3).minimumScaleFactor(0.85)
          openPill
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  var body: some View {
    Group {
      if entry.locked {
        lockedView
      } else if !entry.strokes.isEmpty {
        if family == .systemMedium {
          HStack(spacing: 12) {
            DoodleCanvas(strokes: entry.strokes)
              .aspectRatio(1, contentMode: .fit)
            VStack(alignment: .leading, spacing: 4) {
              if !entry.caption.isEmpty { captionText }
              if entry.sentAt != nil { footerText }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
          }
        } else {
          VStack(spacing: 4) {
            DoodleCanvas(strokes: entry.strokes)
            VStack(spacing: 1) {
              if !entry.caption.isEmpty { captionText }
              if entry.sentAt != nil { footerText }
            }
          }
        }
      } else {
        VStack(spacing: 6) {
          Image(systemName: "pencil.tip").font(.largeTitle).foregroundStyle(Color(red: 0.76, green: 0.27, blue: 0.42))
          Text(entry.hasPhoto ? "\(who) sent a photo" : "No doodle yet").font(.subheadline.weight(.medium))
          Text("Tap to draw one").font(.caption).foregroundStyle(.secondary)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .widgetURL(URL(string: "farbeat://doodle"))
    .containerBackground(for: .widget) { dark ? Color(red: 0.12, green: 0.10, blue: 0.18) : Color(red: 0.98, green: 0.96, blue: 0.95) }
  }
}

struct DoodleWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "DoodleWidget", provider: DoodleProvider()) { entry in
      if QuickHeartShared.signedOut { SignedOutWidgetView() } else { DoodleEntryView(entry: entry) } // R18-05
    }
    .configurationDisplayName("Doodle")
    .description("The latest doodle your partner drew for you.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
