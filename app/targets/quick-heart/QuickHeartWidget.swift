import SwiftUI
import WidgetKit
import AppIntents

struct QuickHeartEntry: TimelineEntry {
  let date: Date
  let partnerName: String
  let todayCount: Int
  let sleeping: Bool
  let tuckedIn: Bool
  let paired: Bool
  var isPreview: Bool = false
}

struct QuickHeartProvider: TimelineProvider {
  private func current() -> QuickHeartEntry {
    QuickHeartEntry(
      date: Date(),
      partnerName: QuickHeartShared.partnerName,
      todayCount: QuickHeartShared.todayCount,
      sleeping: QuickHeartShared.partnerSleeping,
      tuckedIn: QuickHeartShared.tuckedIn,
      paired: QuickHeartShared.isPaired
    )
  }
  func placeholder(in context: Context) -> QuickHeartEntry {
    // Gallery preview: generic name, no made-up count.
    QuickHeartEntry(date: Date(), partnerName: "Your person", todayCount: 0, sleeping: false, tuckedIn: false, paired: true, isPreview: true)
  }
  func getSnapshot(in context: Context, completion: @escaping (QuickHeartEntry) -> Void) { completion(current()) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<QuickHeartEntry>) -> Void) {
    // The app and the intents reload this timeline explicitly; refresh hourly as a floor.
    completion(Timeline(entries: [current()], policy: .after(Date().addingTimeInterval(3600))))
  }
}

struct QuickHeartEntryView: View {
  @Environment(\.widgetFamily) var family
  let entry: QuickHeartEntry
  @Environment(\.colorScheme) private var scheme

  private var night: Bool { entry.paired && entry.sleeping }
  private var dark: Bool { night || scheme == .dark }

  var body: some View {
    switch family {
    case .accessoryCircular:
      // iOS 17 asks every shape for a background, or it draws "Please adopt containerBackground API".
      Group {
        if night && !entry.tuckedIn {
          Button(intent: TuckInIntent()) { Image(systemName: "moon.stars.fill").font(.title2) }
            .buttonStyle(.plain)
        } else if entry.paired {
          Button(intent: SendHeartIntent()) {
            VStack(spacing: 0) {
              Image(systemName: "heart.fill")
              Text("\(entry.todayCount)").font(.custom("Nunito-Bold", size: 11, relativeTo: .caption2))
            }
          }.buttonStyle(.plain)
        } else {
          Image(systemName: "heart")
        }
      }
      .containerBackground(for: .widget) { Color.clear }
    default:
      VStack(spacing: 6) {
        Text(entry.partnerName).font(.custom("Nunito-Bold", size: 12, relativeTo: .caption)).foregroundStyle(.secondary).lineLimit(1)
        if !entry.paired {
          Text("Open the app to set up").font(.custom("Nunito-Regular", size: 13, relativeTo: .footnote)).multilineTextAlignment(.center)
        } else if night && !entry.tuckedIn {
          Button(intent: TuckInIntent()) {
            VStack(spacing: 4) {
              Image(systemName: "moon.stars.fill").font(.largeTitle)
              Text("Tuck in").font(.custom("Nunito-ExtraBold", size: 17, relativeTo: .headline))
            }
          }.buttonStyle(.plain)
        } else if night {
          VStack(spacing: 4) {
            Image(systemName: "moon.zzz.fill").font(.largeTitle)
            Text("Tucked in").font(.custom("Nunito-ExtraBold", size: 17, relativeTo: .headline))
          }
        } else {
          Button(intent: SendHeartIntent()) {
            VStack(spacing: 4) {
              Image(systemName: "heart.fill").font(.largeTitle).foregroundStyle(dark ? Color(red: 0.949, green: 0.549, blue: 0.651) : Color(red: 0.761, green: 0.271, blue: 0.416))
              Text(entry.isPreview ? "Send a heart" : "\(entry.todayCount) sent today").font(.custom("Nunito-Bold", size: 15, relativeTo: .subheadline))
            }
          }.buttonStyle(.plain)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .containerBackground(for: .widget) { dark ? Color(red: 0.12, green: 0.10, blue: 0.18) : Color(red: 0.98, green: 0.96, blue: 0.95) }
      .environment(\.colorScheme, dark ? .dark : .light)
    }
  }
}

struct QuickHeartWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: QuickHeartShared.widgetKind, provider: QuickHeartProvider()) { entry in
      if QuickHeartShared.signedOut { SignedOutWidgetView() } else { QuickHeartEntryView(entry: entry) } // R18-05
    }
    .configurationDisplayName("Quick Heart")
    .description("Send a heart, or tuck your partner in, without opening the app.")
    .supportedFamilies([.systemSmall, .accessoryCircular])
  }
}

@available(iOS 18.0, *)
struct QuickHeartControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "QuickHeartControl") {
      ControlWidgetButton(action: SendHeartIntent()) {
        Label("Send heart", systemImage: "heart.fill")
      }
    }
    .displayName("Send heart")
    .description("Send your partner a heart.")
  }
}

@main
struct QuickHeartBundle: WidgetBundle {
  var body: some Widget {
    QuickHeartWidget()
    DoodleWidget()
    SongWidget()
    DistanceWidget()
    if #available(iOS 18.0, *) {
      QuickHeartControl()
    }
  }
}

/// R18-05 / R18-06: the one signed-out look for every widget in this extension (widget target only: Shared.swift is also built into the iOS 16.4 app) (Figma 154:147). No partner data.
/// No widgetURL: a tap opens the app and the gate shows Welcome back (log in).
struct SignedOutWidgetView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let dark = scheme == .dark
    let rose = dark ? Color(red: 0.949, green: 0.549, blue: 0.651) : Color(red: 0.761, green: 0.271, blue: 0.416)
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "key.fill").font(.title3)
      }
      .accessibilityLabel("Farbeat. Signed out. Tap to sign in")
      .containerBackground(for: .widget) { Color.clear }
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 0) {
        Text("Farbeat").font(.custom("Fraunces-SemiBold", size: 14, relativeTo: .headline))
        Text("Signed out").font(.custom("Nunito-Regular", size: 12, relativeTo: .caption))
        Text("Tap to sign in").font(.custom("Nunito-Regular", size: 12, relativeTo: .caption))
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .containerBackground(for: .widget) { Color.clear }
    default:
      VStack(spacing: 2) {
        ZStack {
          Circle().fill(dark ? Color(red: 0.290, green: 0.176, blue: 0.271) : Color(red: 0.973, green: 0.882, blue: 0.906)).frame(width: 44, height: 44)
          Image(systemName: "key.fill").font(.system(size: 18, weight: .semibold)).foregroundStyle(rose)
        }
        .padding(.bottom, 8)
        Text("Signed out").font(.custom("Nunito-Bold", size: 14, relativeTo: .subheadline))
          .foregroundStyle(dark ? Color(red: 0.957, green: 0.925, blue: 0.910) : Color(red: 0.165, green: 0.122, blue: 0.141))
        Text("Tap to sign in").font(.custom("Nunito-Bold", size: 12, relativeTo: .caption))
          .foregroundStyle(dark ? Color(red: 0.725, green: 0.667, blue: 0.690) : Color(red: 0.310, green: 0.251, blue: 0.275))
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .containerBackground(for: .widget) { dark ? Color(red: 0.122, green: 0.102, blue: 0.180) : Color(red: 0.980, green: 0.961, blue: 0.949) }
    }
  }
}
