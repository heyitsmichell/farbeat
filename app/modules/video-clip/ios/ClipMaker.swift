import AVFoundation

enum ClipProblem: String, Error {
  case failed = "ERR_CLIP_FAILED"
  case cancelled = "ERR_CLIP_CANCELLED"
  case location = "ERR_CLIP_LOCATION"
}

/// The cutting itself, without Expo, so the same file can be run on a Mac against test videos.
/// A reader and a writer instead of an export preset: the presets make a minute about 50 MB, the server's limit.
/// Only picture and sound are read, so the extra tracks of an iPhone video (places among them) never reach the new file.
final class ClipMaker: @unchecked Sendable {
  private let lock = NSLock()
  private var job = 0
  var onProgress: ((Double) -> Void)?

  private func nextJob() -> Int { lock.lock(); defer { lock.unlock() }; job += 1; return job }
  private func isCurrent(_ j: Int) -> Bool { lock.lock(); defer { lock.unlock() }; return j == job }
  func cancel() { _ = nextJob() }

  /// Returns the length of the new file in milliseconds. A new call stops the one before it.
  func make(_ uri: URL, startMs: Double, endMs: Double, out: URL, shortSide: Double, bits: Int) async throws -> Double {
    let mine = nextJob()
    do {
      try await write(uri, startMs, endMs, out, mine, shortSide, bits)
      let made = AVURLAsset(url: out)
      if try await hasLocation(made) { throw ClipProblem.location }
      let ms = try await made.load(.duration).seconds * 1000
      if !isCurrent(mine) { throw ClipProblem.cancelled }
      return ms
    } catch {
      try? FileManager.default.removeItem(at: out)
      throw isCurrent(mine) ? (error as? ClipProblem ?? .failed) : ClipProblem.cancelled
    }
  }

  private func write(_ uri: URL, _ startMs: Double, _ endMs: Double, _ out: URL, _ mine: Int, _ shortSide: Double, _ bits: Int) async throws {
    let asset = AVURLAsset(url: uri, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let start = CMTime(value: CMTimeValue(startMs), timescale: 1000)
    let end = CMTimeMinimum(try await asset.load(.duration), CMTime(value: CMTimeValue(endMs), timescale: 1000))
    guard end > start, let video = try await asset.loadTracks(withMediaType: .video).first else { throw ClipProblem.failed }
    let size = try await video.load(.naturalSize)
    let short = min(size.width, size.height)
    let scale = min(1, shortSide / max(1, short))
    // A small video gains nothing from the high quality bitrate.
    let videoBits = short <= 720 ? min(bits, 2_500_000) : bits
    let even = { (v: Double) in max(2, Int((v * scale / 2).rounded()) * 2) }

    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = CMTimeRange(start: start, end: end)
    try? FileManager.default.removeItem(at: out)
    let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let colour: [String: Any] = [
      AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
      AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
      AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
    ]
    // Asking for ordinary 8-bit colour turns an iPhone's HDR video into one every phone can show.
    let picture = AVAssetReaderTrackOutput(track: video, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
      AVVideoColorPropertiesKey: colour,
    ])
    let pictureIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: even(size.width),
      AVVideoHeightKey: even(size.height),
      AVVideoColorPropertiesKey: colour,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: videoBits,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        AVVideoMaxKeyFrameIntervalDurationKey: 2,
      ] as [String: Any],
    ])
    pictureIn.transform = try await video.load(.preferredTransform)
    var pairs: [(AVAssetReaderOutput, AVAssetWriterInput)] = [(picture, pictureIn)]
    if let audio = try await asset.loadTracks(withMediaType: .audio).first {
      let sound = AVAssetReaderAudioMixOutput(audioTracks: [audio], audioSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 2,
      ])
      let soundIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 128_000,
      ])
      pairs.append((sound, soundIn))
    }
    for (o, i) in pairs {
      o.alwaysCopiesSampleData = false
      i.expectsMediaDataInRealTime = false
      guard reader.canAdd(o), writer.canAdd(i) else { throw ClipProblem.failed }
      reader.add(o)
      writer.add(i)
    }
    guard reader.startReading(), writer.startWriting() else { throw ClipProblem.failed }
    writer.startSession(atSourceTime: start)

    let length = (end - start).seconds
    await withTaskGroup(of: Void.self) { group in
      for (n, pair) in pairs.enumerated() {
        group.addTask { await self.copy(pair.0, pair.1, writer, mine) { t in if n == 0 { self.onProgress?(min(1, max(0, (t - start).seconds / length))) } } }
      }
    }
    if !isCurrent(mine) || reader.status != .completed || writer.status != .writing {
      reader.cancelReading()
      writer.cancelWriting()
      throw ClipProblem.failed
    }
    writer.endSession(atSourceTime: end)
    await writer.finishWriting()
    if writer.status != .completed { throw ClipProblem.failed }
  }

  /// Waits by looking again, not by a callback: a writer that failed may never call back, and the page would wait forever.
  private func copy(_ from: AVAssetReaderOutput, _ to: AVAssetWriterInput, _ writer: AVAssetWriter, _ mine: Int, _ progress: @escaping (CMTime) -> Void) async {
    await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
      DispatchQueue(label: "farbeat.clip").async {
        var told = Date.distantPast
        while self.isCurrent(mine), writer.status == .writing {
          if !to.isReadyForMoreMediaData { usleep(4000); continue }
          let more = autoreleasepool { () -> Bool in
            guard let sample = from.copyNextSampleBuffer(), to.append(sample) else { return false }
            if Date().timeIntervalSince(told) > 0.3 { told = Date(); progress(CMSampleBufferGetPresentationTimeStamp(sample)) }
            return true
          }
          if !more { break }
        }
        if writer.status == .writing { to.markAsFinished() }
        done.resume()
      }
    }
  }

  /// Looks in the file and in every track. A separate metadata track (iPhone writes places there too) counts as one.
  func hasLocation(_ asset: AVAsset) async throws -> Bool {
    var items = try await asset.load(.metadata)
    for format in try await asset.load(.availableMetadataFormats) { items += try await asset.loadMetadata(for: format) }
    for track in try await asset.load(.tracks) {
      if track.mediaType == .metadata { return true }
      items += try await track.load(.metadata)
    }
    return items.contains { item in
      let id = (item.identifier?.rawValue ?? "").lowercased()
      return id.contains("location") || id.contains("xyz") || id.contains("loci") || item.commonKey == .commonKeyLocation
    }
  }
}
