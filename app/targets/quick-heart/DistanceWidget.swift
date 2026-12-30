import SwiftUI
import WidgetKit

// Distance widget (free): how far apart you are, and closer when one of you travels.
// No logic here: the app writes a list of ready-made pictures (distance_json, App Group, via
// CoupleWidgetActionsModule.setDistance) and the widget draws the last one that is due.
// Design: Figma page 02, section 240:2957. Words and rules: docs/CONTRACT-distance-widget-2026-12-25.md.
private let distanceGroup = "group.app.farbeat"
private let distanceKey = "distance_json"
private let distanceMax = 100 // pictures handed to the system at once

/// One picture, finished words included.
struct DistanceItem {
  var at: Double = 0 // milliseconds
  var big = ""
  var about = false
  var l1 = ""
  var l2 = ""
  var wide = ""
  var lock = ""
  var circ: [String]? = nil
  var inline = ""
  var them: Double = 0
  var me: Double = 1
  var ring: Double? = nil
  var plane: String? = nil
  var dashed: String? = nil
  var heart = false
  var together = false
  var themName: String? = nil
  var meName: String? = nil
  var url: String? = nil
  var say = ""
  var sayLock = ""
  /// Mochi body colours (Your Mochi colour, 0072; contract §5). Missing or unreadable: yellow for me, pink for them.
  var meColour: UInt32 = 0xFFE7A8
  var themColour: UInt32 = 0xFBC9D5
}

/// "#RRGGBB" from the app, or nil.
private func distanceColour(_ v: Any?) -> UInt32? {
  guard var s = (v as? String)?.trimmingCharacters(in: .whitespaces) else { return nil }
  if s.hasPrefix("#") { s.removeFirst() }
  guard s.count == 6, s.allSatisfy({ $0.isHexDigit }) else { return nil }
  return UInt32(s, radix: 16)
}

struct DistanceEntry: TimelineEntry {
  let date: Date
  let look: String
  let item: DistanceItem
}

/// Unknown fields are ignored and missing ones keep their default. A picture without a time or a big line is skipped.
private func parseDistance(_ json: String) -> (look: String, items: [DistanceItem])? {
  guard let data = json.data(using: .utf8),
        let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let raw = root["entries"] as? [Any] else { return nil }
  let meColour = distanceColour(root["me"]) ?? 0xFFE7A8
  let themColour = distanceColour(root["them"]) ?? 0xFBC9D5
  let items: [DistanceItem] = raw.compactMap { one in
    guard let e = one as? [String: Any], let at = e["at"] as? Double, let big = e["big"] as? String else { return nil }
    var i = DistanceItem()
    i.at = at
    i.big = big
    i.about = e["about"] as? Bool ?? false
    i.l1 = e["l1"] as? String ?? ""
    i.l2 = e["l2"] as? String ?? ""
    i.wide = e["wide"] as? String ?? ""
    i.lock = e["lock"] as? String ?? ""
    i.circ = (e["circ"] as? [String]).flatMap { $0.count == 2 ? $0 : nil }
    i.inline = e["inline"] as? String ?? big
    i.them = min(max(e["them"] as? Double ?? 0, 0), 1)
    i.me = min(max(e["me"] as? Double ?? 1, 0), 1)
    i.ring = (e["ring"] as? Double).map { min(max($0, 0), 1) }
    i.plane = e["plane"] as? String
    i.dashed = e["dashed"] as? String
    i.heart = e["heart"] as? Bool ?? false
    i.together = e["card"] as? String == "together"
    let names = e["names"] as? [String: Any]
    i.themName = names?["them"] as? String
    i.meName = names?["me"] as? String
    i.url = e["url"] as? String
    i.say = e["say"] as? String ?? ""
    i.sayLock = e["sayLock"] as? String ?? ""
    i.meColour = meColour
    i.themColour = themColour
    return i
  }
  return items.isEmpty ? nil : (root["look"] as? String ?? "system", items)
}

/// The three states without a list. These are the only words written here.
private func noListItem(big: String, sub: String, wide: String? = nil, dashed: String?) -> DistanceItem {
  var i = DistanceItem()
  i.big = big
  i.l1 = sub
  i.wide = wide ?? sub
  i.lock = sub
  i.inline = big
  i.dashed = dashed
  i.say = sub.isEmpty ? big : "\(big). \(wide ?? sub)"
  i.sayLock = sub.isEmpty ? big : "\(big). \(sub)"
  return i
}

struct DistanceProvider: TimelineProvider {
  private func pictures(now: Date = Date()) -> (entries: [DistanceEntry], more: Bool) {
    let d = UserDefaults(suiteName: distanceGroup)
    func only(_ item: DistanceItem) -> (entries: [DistanceEntry], more: Bool) {
      ([DistanceEntry(date: now, look: "system", item: item)], false)
    }
    if QuickHeartShared.signedOut {
      return only(noListItem(big: "Signed out", sub: "Tap to sign in", dashed: "both"))
    }
    if let list = parseDistance(d?.string(forKey: distanceKey) ?? "") {
      let due = now.timeIntervalSince1970 * 1000
      let from = list.items.lastIndex { $0.at <= due } ?? 0
      let part = list.items[from...].prefix(distanceMax)
      let entries = part.map { DistanceEntry(date: Date(timeIntervalSince1970: $0.at / 1000), look: list.look, item: $0) }
      return (entries, from + part.count < list.items.count)
    }
    if !QuickHeartShared.isPaired {
      return only(noListItem(big: "Pair up to begin", sub: "A line needs two", wide: "A line needs two. Tap to invite your person.", dashed: "them"))
    }
    return only(noListItem(big: "Open Farbeat to set this up", sub: "", dashed: nil))
  }

  func placeholder(in context: Context) -> DistanceEntry { pictures().entries[0] }
  func getSnapshot(in context: Context, completion: @escaping (DistanceEntry) -> Void) { completion(pictures().entries[0]) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<DistanceEntry>) -> Void) {
    // The app reloads this when the list changes. After the very last picture the resting one just stays.
    let p = pictures()
    completion(Timeline(entries: p.entries, policy: p.more ? .after(p.entries[p.entries.count - 1].date) : .never))
  }
}

private func distanceHex(_ v: UInt32) -> Color {
  Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
}

private struct DistancePalette {
  let card: Color
  let ink: Color
  let muted: Color
  let line: Color
  var edge: Color? = nil

  static let light = DistancePalette(card: distanceHex(0xFFF7F1), ink: distanceHex(0x3B2A2F), muted: distanceHex(0x7A6268), line: distanceHex(0xC2456A))
  static let dusk = DistancePalette(card: distanceHex(0x33284A), ink: distanceHex(0xF7EEF6), muted: distanceHex(0xCDBEDB), line: distanceHex(0xFFD89A))
  static let midnight = DistancePalette(card: .black, ink: distanceHex(0xF7EEF6), muted: distanceHex(0xBDB0C2), line: distanceHex(0xFFD89A), edge: distanceHex(0x2E2638))
}

/// Mochi's body (src/components/Mochi.tsx), in its 120 x 102 box.
private func mochiBody() -> Path {
  Path { p in
    p.move(to: CGPoint(x: 14, y: 72))
    p.addCurve(to: CGPoint(x: 59, y: 12), control1: CGPoint(x: 13, y: 35), control2: CGPoint(x: 35, y: 12))
    p.addCurve(to: CGPoint(x: 106, y: 73), control1: CGPoint(x: 85, y: 11), control2: CGPoint(x: 107, y: 33))
    p.addCurve(to: CGPoint(x: 61, y: 94), control1: CGPoint(x: 105, y: 89), control2: CGPoint(x: 93, y: 94.5))
    p.addCurve(to: CGPoint(x: 14, y: 72), control1: CGPoint(x: 28, y: 93), control2: CGPoint(x: 15, y: 87))
    p.closeSubpath()
  }
}

private func dot(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat) -> Path {
  Path(ellipseIn: CGRect(x: x - rx, y: y - ry, width: rx * 2, height: ry * 2))
}

/// A happy Mochi, `width` wide. In one colour (tinted, Lock Screen) the partner is filled and me is an outline.
/// `colour`: the body colour the person picked (Your Mochi); nil keeps yellow for me and pink for the partner.
private func drawMochi(_ context: GraphicsContext, x: CGFloat, y: CGFloat, width: CGFloat, partner: Bool, mono: Bool, dashed: Bool, colour: UInt32? = nil) {
  var c = context
  let s = width / 120
  c.translateBy(x: x, y: y)
  c.scaleBy(x: s, y: s)
  let body = mochiBody()
  let ink = distanceHex(0x3B2A2F)
  if dashed {
    c.stroke(body, with: .color(mono ? Color.primary.opacity(0.8) : distanceHex(0xB08A96)),
             style: StrokeStyle(lineWidth: max(1, 1.7 / 48 * width) / s, dash: [3.5 / 48 * width / s, 3.5 / 48 * width / s]))
    return
  }
  if mono {
    if partner {
      c.fill(body, with: .color(.primary))
      c.blendMode = .destinationOut
      c.fill(dot(46, 58, 6, 6), with: .color(.black))
      c.fill(dot(74, 58, 6, 6), with: .color(.black))
    } else {
      c.stroke(body, with: .color(.primary), lineWidth: max(1.2 / s, 7))
      c.fill(dot(46, 58, 6, 6), with: .color(.primary))
      c.fill(dot(74, 58, 6, 6), with: .color(.primary))
    }
    return
  }
  c.fill(body, with: .color(distanceHex(colour ?? (partner ? 0xFBC9D5 : 0xFFE7A8))))
  c.stroke(body, with: .color(ink), style: StrokeStyle(lineWidth: max(0.8 / s, 2.6), lineJoin: .round))
  let shine = dot(0, 0, 12, 7).applying(CGAffineTransform(translationX: 42, y: 32).rotated(by: -24 * .pi / 180))
  c.fill(shine, with: .color(.white.opacity(0.7)))
  c.fill(dot(36, 69.5, 8, 4.5), with: .color(distanceHex(0xF28CA6).opacity(0.55)))
  c.fill(dot(84.5, 71, 8, 4.5), with: .color(distanceHex(0xF28CA6).opacity(0.55)))
  c.fill(dot(46, 58, 4, 4), with: .color(ink))
  c.fill(dot(74, 58, 4, 4), with: .color(ink))
  c.fill(dot(47.5, 56.5, 1.3, 1.3), with: .color(.white))
  c.fill(dot(75.5, 56.5, 1.3, 1.3), with: .color(.white))
  let mouth = Path { p in
    p.move(to: CGPoint(x: 53, y: 68))
    p.addQuadCurve(to: CGPoint(x: 60, y: 68), control: CGPoint(x: 56.5, y: 72))
    p.addQuadCurve(to: CGPoint(x: 67, y: 68), control: CGPoint(x: 63.5, y: 72))
  }
  c.stroke(mouth, with: .color(ink), style: StrokeStyle(lineWidth: 2.2, lineCap: .round))
}

private struct DistanceHeart: Shape {
  func path(in r: CGRect) -> Path {
    Path { p in
      func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x / 12.4 * r.width, y: r.minY + y / 11.4 * r.height) }
      p.move(to: pt(6.2, 11.4))
      p.addCurve(to: pt(0, 3.8), control1: pt(1.6, 8.1), control2: pt(0, 6.1))
      p.addCurve(to: pt(6.2, 2.5), control1: pt(-0.7, 0), control2: pt(4.9, -1.6))
      p.addCurve(to: pt(12.4, 3.8), control1: pt(7.5, -1.6), control2: pt(13.1, 0))
      p.addCurve(to: pt(6.2, 11.4), control1: pt(12.4, 6.1), control2: pt(10.8, 8.1))
      p.closeSubpath()
    }
  }
}

/// The dotted line with both Mochis on it, or the two of them side by side when together.
private struct DistancePicture: View {
  let item: DistanceItem
  let width: CGFloat
  let mochi: CGFloat
  let line: Color
  let mono: Bool

  private var mochiHeight: CGFloat { mochi * 0.85 }
  private var rise: CGFloat { mochi * 0.28 }

  var body: some View {
    if item.together { pair } else { onTheLine }
  }

  private var pair: some View {
    let gap = mochi * 0.79 // the two lean on each other, as drawn
    return VStack(spacing: 1) {
      heart(mochi * 0.26)
      Canvas { c, size in
        let left = (size.width - gap - mochi) / 2
        drawMochi(c, x: left, y: 0, width: mochi, partner: true, mono: mono, dashed: false, colour: item.themColour)
        drawMochi(c, x: left + gap, y: 0, width: mochi, partner: false, mono: mono, dashed: false, colour: item.meColour)
      }
      .frame(width: width, height: mochiHeight)
      .padding(.top, -0.09 * mochi) // the empty edges of Mochi's box
      .padding(.bottom, -0.06 * mochi)
    }
    .frame(width: width)
  }

  private func heart(_ side: CGFloat) -> some View {
    DistanceHeart().fill(mono ? Color.primary : line).frame(width: side, height: side * 0.92)
      .opacity(item.heart ? 1 : 0)
      .widgetAccentable()
  }

  private var onTheLine: some View {
    // Same places as Android: they can never overlap.
    let themX = CGFloat(item.them) * (width - 2 * mochi)
    let meX = mochi + CGFloat(item.me) * (width - 2 * mochi)
    let start = mochi / 2, end = width - mochi / 2
    let endY = rise + mochiHeight / 2 - mochi * 0.05
    func t(_ x: CGFloat) -> CGFloat { min(max((x - start) / max(end - start, 1), 0), 1) }
    func arcY(_ t: CGFloat) -> CGFloat { endY - 4 * rise * t * (1 - t) }
    func top(_ x: CGFloat) -> CGFloat { arcY(t(x + mochi / 2)) + mochi * 0.05 - mochiHeight / 2 }
    func part(_ a: CGFloat, _ b: CGFloat) -> Path {
      Path { p in
        guard b > a else { return }
        for k in 0...40 {
          let u = a + (b - a) * CGFloat(k) / 40
          let q = CGPoint(x: start + (end - start) * u, y: arcY(u))
          if k == 0 { p.move(to: q) } else { p.addLine(to: q) }
        }
      }
    }
    let dashedThem = item.dashed == "them" || item.dashed == "both"
    let dashedMe = item.dashed == "me" || item.dashed == "both"
    let trim = mochi * (mono || item.dashed != nil ? 0.44 : 0.26)
    let from = t(themX + mochi / 2 + trim), to = t(meX + mochi / 2 - trim)
    let themFlown = item.plane == "them" || item.plane == "both"
    let meFlown = item.plane == "me" || item.plane == "both"
    let dots = StrokeStyle(lineWidth: max(1.6, min(2.2, mochi * 0.06)), lineCap: .round, dash: [0.01, mochi < 24 ? 4 : 5.5])
    let colour = mono ? Color.primary : line
    // The picture is only as tall as what is drawn in it, so that it fits small cards.
    let themTop = top(themX), meTop = top(meX)
    let heartY = arcY(t((themX + meX + mochi) / 2))
    var highest = min(themTop + 0.09 * mochi, meTop + 0.09 * mochi, arcY(0.5) - 1.5)
    if item.heart { highest = min(highest, heartY - 0.14 * mochi) }
    var lowest = max(themTop, meTop) + 0.79 * mochi
    lowest = max(lowest, endY + 1.5)
    if ["them", "both", "themHome", "bothHome"].contains(item.plane ?? "") { lowest = max(lowest, themTop + 1.14 * mochi + 1) }
    if ["me", "both", "meHome", "bothHome"].contains(item.plane ?? "") { lowest = max(lowest, meTop + 1.14 * mochi + 1) }

    return ZStack(alignment: .top) {
      Canvas { c, _ in
        c.translateBy(x: 0, y: -highest)
        c.stroke(part(from, to), with: .color(colour), style: dots)
        if themFlown { c.stroke(part(0, t(themX + mochi / 2 - trim)), with: .color(colour.opacity(0.3)), style: dots) }
        if meFlown { c.stroke(part(t(meX + mochi / 2 + trim), 1), with: .color(colour.opacity(0.3)), style: dots) }
      }
      .widgetAccentable()
      Canvas { c, _ in
        c.translateBy(x: 0, y: -highest)
        // Paper planes go under the Mochis and point the way they travel.
        if ["them", "both", "themHome", "bothHome"].contains(item.plane ?? "") {
          drawPlane(c, x: themX, y: top(themX), toRight: item.plane == "them" || item.plane == "both")
        }
        if ["me", "both", "meHome", "bothHome"].contains(item.plane ?? "") {
          drawPlane(c, x: meX, y: top(meX), toRight: item.plane == "meHome" || item.plane == "bothHome")
        }
        drawMochi(c, x: themX, y: top(themX), width: mochi, partner: true, mono: mono, dashed: dashedThem, colour: item.themColour)
        drawMochi(c, x: meX, y: top(meX), width: mochi, partner: false, mono: mono, dashed: dashedMe, colour: item.meColour)
      }
      if item.heart {
        heart(mochi * 0.28)
          .position(x: (themX + meX + mochi) / 2, y: heartY - highest)
      }
    }
    .frame(width: width, height: lowest - highest)
  }

  private func drawPlane(_ c: GraphicsContext, x: CGFloat, y: CGFloat, toRight: Bool) {
    func pt(_ px: CGFloat, _ py: CGFloat) -> CGPoint {
      let dx = (0.05 + px) * mochi
      return CGPoint(x: x + (toRight ? dx : mochi - dx), y: y + (0.65 + py) * mochi)
    }
    let p = Path { p in
      p.move(to: pt(0, 0))
      p.addLine(to: pt(0.93, 0.1))
      p.addLine(to: pt(0.08, 0.49))
      p.addLine(to: pt(0.24, 0.21))
      p.closeSubpath()
    }
    c.fill(p, with: .color(mono ? .primary : .white))
    c.stroke(p, with: .color(mono ? .primary : line), style: StrokeStyle(lineWidth: max(1, mochi * 0.06), lineJoin: .round))
  }
}

struct DistanceEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var rendering
  @Environment(\.showsWidgetContainerBackground) private var hasCard
  let entry: DistanceEntry

  private var item: DistanceItem { entry.item }
  private var accessory: Bool { family == .accessoryRectangular || family == .accessoryCircular || family == .accessoryInline }
  private var mono: Bool { accessory || rendering != .fullColor }
  // StandBy (small only) shows this card while the phone is locked: no city there. sayLock differs from say when l1 or l2 names one.
  private var hidesCity: Bool { family == .systemSmall && !hasCard && item.say != item.sayLock }

  private var palette: DistancePalette {
    // StandBy takes the card away and shows it on black: light words there.
    if !hasCard { return .dusk }
    switch entry.look {
    case "light": return .light
    case "dusk": return .dusk
    case "midnight": return .midnight
    default: return scheme == .dark ? .dusk : .light
    }
  }

  private var ink: Color { mono ? .primary : palette.ink }
  private var muted: Color { mono ? .secondary : (item.together ? palette.ink : palette.muted) }
  private var cardColour: Color {
    if item.together && entry.look != "midnight" {
      return distanceHex(entry.look == "dusk" || (entry.look != "light" && scheme == .dark) ? 0x4A2B3F : 0xF9D3DA)
    }
    return palette.card
  }

  private func nunito(_ weight: String, _ size: CGFloat) -> Font { .custom("Nunito-\(weight)", size: size, relativeTo: .body) }

  /// The big line: a number or a few words, with "about" (already in the words) drawn smaller.
  private func bigText(number: CGFloat, words: CGFloat) -> some View {
    var lead = ""
    var rest = item.big
    if item.about, rest.first?.isNumber == false, let space = rest.firstIndex(of: " ") {
      lead = String(rest[...space])
      rest = String(rest[rest.index(after: space)...])
    }
    let isNumber = rest.first?.isNumber == true
    let size = isNumber ? number : words
    let text = Text(lead).font(nunito("Bold", size * 0.62)) + Text(rest).font(.custom("Fraunces-SemiBold", size: size, relativeTo: .title))
    return text
      .foregroundStyle(ink)
      .lineLimit(isNumber ? 1 : 2)
      .minimumScaleFactor(isNumber ? 0.5 : 0.7)
      .fixedSize(horizontal: false, vertical: true)
      .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
      .widgetAccentable()
  }

  private func line(_ text: String, _ weight: String, _ size: CGFloat, _ colour: Color, lines: Int = 2) -> some View {
    Text(text).font(nunito(weight, size)).foregroundStyle(colour).lineLimit(lines).minimumScaleFactor(0.7)
  }

  private func picture(_ width: CGFloat, mochi: CGFloat) -> some View {
    DistancePicture(item: item, width: width, mochi: mochi, line: palette.line, mono: mono)
  }

  // MARK: cards

  /// The picture shrinks before it goes: full, 0.8, 0.62, then the smallest that still reads.
  private func steps(_ full: CGFloat, floor: CGFloat) -> [CGFloat] {
    [1, 0.8, 0.62, 0].map { max(floor, full * $0) }
  }

  /// `mochi` nil = no picture: the number and the lines stay together.
  private func card(_ width: CGFloat, mochi: CGFloat?, second: Bool) -> some View {
    let medium = family == .systemMedium
    return VStack(alignment: .leading, spacing: mochi == nil ? 2 : 0) {
      if let mochi {
        picture(width, mochi: mochi)
        if medium && (item.themName != nil || item.meName != nil) {
          HStack {
            line(item.themName ?? "", "Bold", 12, muted, lines: 1)
            Spacer(minLength: 4)
            line(item.meName ?? "", "Bold", 12, muted, lines: 1)
          }
        }
        Spacer(minLength: 1)
      }
      if medium {
        if !item.big.isEmpty { bigText(number: 32, words: 32) }
        // A sentence that only just misses the width gets smaller, not a second line.
        if !item.wide.isEmpty { line(item.wide, "Bold", 13, muted, lines: item.wide.count <= 54 ? 1 : 2) }
      } else {
        if !item.big.isEmpty { bigText(number: 26, words: 19) }
        if mochi != nil { Spacer(minLength: 1) }
        let first = hidesCity ? item.lock : item.l1
        if !first.isEmpty { line(first, "Bold", 12, muted) }
        if second && !hidesCity && !item.l2.isEmpty { line(item.l2, "ExtraBold", 13, ink, lines: 1) }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  private var homeCard: some View {
    GeometryReader { geo in
      let w = geo.size.width
      let s = steps(family == .systemMedium ? min(48, w * 0.16) : min(36, w * 0.29), floor: 22)
      // Large text: the picture goes first, then the second line. The number always stays.
      ViewThatFits(in: .vertical) {
        card(w, mochi: s[0], second: true)
        card(w, mochi: s[1], second: true)
        card(w, mochi: s[2], second: true)
        card(w, mochi: s[3], second: true)
        card(w, mochi: nil, second: true)
        card(w, mochi: nil, second: false)
      }
      .frame(width: w, height: geo.size.height)
    }
  }

  // MARK: Lock Screen (never a city: only lock, inline, circ and sayLock)

  private func rectangle(_ width: CGFloat, mochi: CGFloat?, second: Bool) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      if !item.big.isEmpty { // the resting picture without a number has no words
        Text(item.big).font(nunito("ExtraBold", 15)).lineLimit(2).minimumScaleFactor(0.7)
          .fixedSize(horizontal: false, vertical: true).widgetAccentable()
      }
      if let mochi { picture(width, mochi: mochi) }
      if second && !item.lock.isEmpty { line(item.lock, "Bold", 12, .primary, lines: 1) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  private var lockRectangle: some View {
    GeometryReader { geo in
      let w = geo.size.width
      let s = steps(min(20, w * 0.14), floor: 14)
      ViewThatFits(in: .vertical) {
        rectangle(w, mochi: s[0], second: true)
        rectangle(w, mochi: s[1], second: true)
        rectangle(w, mochi: s[2], second: true)
        rectangle(w, mochi: s[3], second: true)
        rectangle(w, mochi: nil, second: true)
        rectangle(w, mochi: nil, second: false)
      }
      .frame(width: w, height: geo.size.height)
    }
  }

  private var lockCircle: some View {
    GeometryReader { geo in
      let d = min(geo.size.width, geo.size.height)
      let k = d / 62
      ZStack {
        AccessoryWidgetBackground()
        if let ring = item.ring {
          Circle().stroke(Color.primary.opacity(0.3), lineWidth: 3 * k).padding(3 * k)
          Circle().trim(from: 0, to: ring).stroke(Color.primary, lineWidth: 3 * k).rotationEffect(.degrees(-90)).padding(3 * k)
            .widgetAccentable()
        }
        if let circ = item.circ {
          VStack(spacing: -1) {
            circleTop(k)
            Text(circ[0]).font(.custom("Nunito-ExtraBold", fixedSize: 15.5 * k)).lineLimit(1).minimumScaleFactor(0.7).widgetAccentable()
            Text(circ[1]).font(.custom("Nunito-Bold", fixedSize: 10.5 * k)).lineLimit(1).minimumScaleFactor(0.7)
          }
          .padding(.horizontal, 7 * k)
        } else {
          pairOfMochis(width: d, mochi: 24 * k, heart: item.heart)
        }
      }
      .frame(width: geo.size.width, height: geo.size.height)
    }
  }

  /// Above the number: the plane during a trip, else the two of you.
  @ViewBuilder private func circleTop(_ k: CGFloat) -> some View {
    if item.plane != nil {
      Canvas { c, size in
        let p = Path { p in
          p.move(to: CGPoint(x: 0, y: 0))
          p.addLine(to: CGPoint(x: size.width, y: size.height * 0.2))
          p.addLine(to: CGPoint(x: size.width * 0.08, y: size.height))
          p.addLine(to: CGPoint(x: size.width * 0.26, y: size.height * 0.43))
          p.closeSubpath()
        }
        c.fill(p, with: .color(.primary))
      }
      .frame(width: 13 * k, height: 7 * k)
      .scaleEffect(x: item.plane == "me" || item.plane == "themHome" ? -1 : 1)
      .padding(.bottom, 2 * k)
    } else {
      Canvas { c, _ in
        drawMochi(c, x: 0, y: 0, width: 13 * k, partner: true, mono: true, dashed: false)
        drawMochi(c, x: 15 * k, y: 0, width: 13 * k, partner: false, mono: true, dashed: false)
      }
      .frame(width: 28 * k, height: 11 * k)
    }
  }

  private func pairOfMochis(width: CGFloat, mochi: CGFloat, heart: Bool) -> some View {
    var pair = item
    pair.together = true
    pair.heart = heart
    return DistancePicture(item: pair, width: width, mochi: mochi, line: palette.line, mono: true)
  }

  /// Never blank: with only the two Mochis there is nothing to say but the widget's name.
  private var spoken: String {
    let say = accessory || !hasCard ? item.sayLock : item.say
    return say.isEmpty ? "Distance" : say
  }

  private var link: URL? { item.url.flatMap { URL(string: $0) } }

  var body: some View {
    Group {
      switch family {
      case .accessoryInline: Text(item.inline.isEmpty ? "Farbeat" : item.inline)
      case .accessoryCircular: lockCircle
      case .accessoryRectangular: lockRectangle
      default: homeCard
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
    .widgetURL(link)
    .containerBackground(for: .widget) {
      if accessory {
        Color.clear
      } else {
        ZStack {
          cardColour
          if let edge = palette.edge { ContainerRelativeShape().strokeBorder(edge, lineWidth: 1) }
        }
      }
    }
  }
}

struct DistanceWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "DistanceWidget", provider: DistanceProvider()) { entry in
      DistanceEntryView(entry: entry) // signed out is one of its own states (it needs a Lock Screen form)
    }
    .configurationDisplayName("Distance")
    .description("How far apart you are, and closer when one of you travels.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
  }
}
