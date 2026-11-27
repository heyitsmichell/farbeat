import CoreHaptics
import ExpoModulesCore

struct HapticEventRecord: Record {
  @Field var t_ms: Int = 0
  @Field var dur_ms: Int = 50
  @Field var intensity: Double = 0.7
}

public class CoupleHapticsModule: Module {
  private var engine: CHHapticEngine?
  private var player: CHHapticPatternPlayer?

  public func definition() -> ModuleDefinition {
    Name("CoupleHaptics")

    Function("isSupported") { () -> Bool in
      CHHapticEngine.capabilitiesForHardware().supportsHaptics
    }

    Function("playPattern") { (events: [HapticEventRecord]) -> Bool in
      guard CHHapticEngine.capabilitiesForHardware().supportsHaptics, !events.isEmpty else { return false }
      do {
        if self.engine == nil {
          let e = try CHHapticEngine()
          e.isAutoShutdownEnabled = true
          e.resetHandler = { [weak self] in try? self?.engine?.start() }
          self.engine = e
        }
        try self.engine?.start()
        let chEvents: [CHHapticEvent] = events.sorted { $0.t_ms < $1.t_ms }.prefix(32).map { e in
          let intensity = Float(min(1.0, max(0.0, e.intensity)))
          let dur = Double(min(500, max(10, e.dur_ms))) / 1000.0
          let params = [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.4),
          ]
          let t = Double(min(10_000, max(0, e.t_ms))) / 1000.0
          // Short taps are transient "thumps"; longer holds are continuous.
          if dur < 0.08 {
            return CHHapticEvent(eventType: .hapticTransient, parameters: params, relativeTime: t)
          }
          return CHHapticEvent(eventType: .hapticContinuous, parameters: params, relativeTime: t, duration: dur)
        }
        let pattern = try CHHapticPattern(events: chEvents, parameters: [])
        let p = try self.engine!.makePlayer(with: pattern)
        self.player = p
        try p.start(atTime: CHHapticTimeImmediate)
        return true
      } catch {
        return false
      }
    }

    Function("cancel") { () -> Void in
      try? self.player?.cancel()
    }
  }
}
