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
      QuickHeartEntryView(entry: entry)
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
    if #available(iOS 18.0, *) {
      QuickHeartControl()
    }
  }
}
