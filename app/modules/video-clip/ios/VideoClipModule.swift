import AVFoundation
import ExpoModulesCore

private final class ClipError: GenericException<String>, @unchecked Sendable {
  override var code: String { param }
  override var reason: String { "The video could not be prepared" }
}

public class VideoClipModule: Module {
  private let maker = ClipMaker()

  public func definition() -> ModuleDefinition {
    Name("VideoClip")
    Events("onProgress")

    OnCreate { [weak self] in self?.maker.onProgress = { p in self?.sendEvent("onProgress", ["progress": p]) } }
    OnDestroy { self.maker.cancel() }

    AsyncFunction("durationMs") { (uri: URL) async throws -> Double in
      let time = try await AVURLAsset(url: uri).load(.duration)
      return time.seconds.isFinite ? time.seconds * 1000 : 0
    }

    AsyncFunction("prepare") { (uri: URL, startMs: Double, endMs: Double, outUri: URL, shortSide: Double, bitrate: Int) async throws -> [String: Double] in
      do {
        return ["durationMs": try await self.maker.make(uri, startMs: startMs, endMs: endMs, out: outUri, shortSide: shortSide, bits: bitrate)]
      } catch {
        throw ClipError((error as? ClipProblem ?? .failed).rawValue)
      }
    }

    AsyncFunction("cancel") { () -> Void in self.maker.cancel() }
  }
}
