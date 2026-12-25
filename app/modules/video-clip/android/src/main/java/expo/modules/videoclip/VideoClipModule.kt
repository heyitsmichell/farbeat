package expo.modules.videoclip

import android.content.ContentValues
import android.content.Context
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

private const val NORMAL_SIDE = 720
private const val NORMAL_BITRATE = 2_500_000

/** What the new video should be at most. */
private class Make(val shortSide: Int, val bitrate: Int)

@OptIn(UnstableApi::class)
class VideoClipModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var running: Transformer? = null
  private var pending: Promise? = null
  private var output: File? = null
  private var closed = false
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private data class Info(val durationMs: Long, val shortSide: Int, val hasLocation: Boolean)

  private fun look(uri: Uri): Info {
    val r = MediaMetadataRetriever()
    try {
      r.setDataSource(context, uri)
      fun number(key: Int) = r.extractMetadata(key)?.toLongOrNull() ?: 0L
      return Info(
        number(MediaMetadataRetriever.METADATA_KEY_DURATION),
        minOf(number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH), number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)).toInt(),
        !r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_LOCATION).isNullOrBlank(),
      )
    } finally { r.release() }
  }

  /** Main thread only. Ends the current job once: `finish` gets its promise and its file. */
  private fun end(finish: (Promise, File) -> Unit) {
    val p = pending
    val f = output
    running = null; pending = null; output = null
    if (p != null && f != null) finish(p, f)
  }

  private fun fail(p: Promise, f: File, code: String, e: Throwable?) {
    f.delete()
    p.reject(CodedException(code, "The video could not be prepared", e))
  }

  private fun stop() = end { p, f -> fail(p, f, "ERR_CLIP_CANCELLED", null) }

  private fun watchProgress(t: Transformer) {
    if (running !== t) return
    val holder = ProgressHolder()
    if (t.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) sendEvent("onProgress", mapOf("progress" to holder.progress / 100.0))
    main.postDelayed({ watchProgress(t) }, 300)
  }

  private fun start(uri: Uri, startMs: Long, endMs: Long, shortSide: Int, make: Make, out: File, promise: Promise) {
    running?.cancel()
    stop()
    pending = promise; output = out
    if (closed) { stop(); return }
    try { build(uri, startMs, endMs, shortSide, make, out) } catch (e: Exception) { end { p, f -> fail(p, f, "ERR_CLIP_FAILED", e) } }
  }

  private fun build(uri: Uri, startMs: Long, endMs: Long, shortSide: Int, make: Make, out: File) {
    val item = MediaItem.Builder().setUri(uri).setClippingConfiguration(
      MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build(),
    ).build()
    val effects = if (shortSide > make.shortSide) Effects(emptyList(), listOf(Presentation.createForShortSide(make.shortSide))) else Effects.EMPTY
    // A small video gains nothing from the high quality bitrate.
    val bitrate = if (shortSide in 1..NORMAL_SIDE) minOf(make.bitrate, NORMAL_BITRATE) else make.bitrate
    val edited = EditedMediaItem.Builder(item).setEffects(effects).build()
    val composition = Composition.Builder(EditedMediaItemSequence.Builder(edited).build())
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build()
    val t = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(
        DefaultEncoderFactory.Builder(context)
          .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build()).build(),
      )
      // Media3 copies the place it was filmed into the new file unless every extra entry is dropped here.
      .setMuxerFactory(InAppMp4Muxer.Factory { entries -> entries.clear() })
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) = end { p, f ->
          try {
            val info = look(Uri.fromFile(f))
            if (info.hasLocation) fail(p, f, "ERR_CLIP_LOCATION", null) else p.resolve(mapOf("durationMs" to info.durationMs.toDouble()))
          } catch (e: Exception) { fail(p, f, "ERR_CLIP_FAILED", e) }
        }
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) =
          end { p, f -> fail(p, f, "ERR_CLIP_FAILED", exportException) }
      })
      .build()
    running = t
    t.start(composition, out.absolutePath)
    watchProgress(t)
  }

  private fun copyToGallery(source: File, name: String, mime: String) {
    val resolver = context.contentResolver
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      // Android 10 and newer: adding our own file needs no permission.
      val values = ContentValues().apply {
        put(MediaStore.Video.Media.DISPLAY_NAME, name)
        put(MediaStore.Video.Media.MIME_TYPE, mime)
        put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Farbeat")
        put(MediaStore.Video.Media.IS_PENDING, 1)
      }
      val target = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
        ?: throw CodedException("ERR_SAVE_FAILED", "No place in the gallery", null)
      try {
        (resolver.openOutputStream(target) ?: throw CodedException("ERR_SAVE_FAILED", "The gallery did not open", null))
          .use { out -> source.inputStream().use { it.copyTo(out) } }
        resolver.update(target, ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) { resolver.delete(target, null, null); throw e }
      return
    }
    @Suppress("DEPRECATION")
    val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Farbeat")
    if (!dir.exists() && !dir.mkdirs()) throw CodedException("ERR_SAVE_FAILED", "No folder in the gallery", null)
    val target = File(dir, name)
    try { source.copyTo(target, overwrite = true) } catch (e: Exception) { target.delete(); throw e }
    MediaScannerConnection.scanFile(context, arrayOf(target.absolutePath), arrayOf(mime), null)
  }

  private fun fileOf(uri: String) = File(Uri.parse(uri).path ?: throw CodedException("ERR_CLIP_FAILED", "Not a file", null))

  override fun definition() = ModuleDefinition {
    Name("VideoClip")
    Events("onProgress")

    AsyncFunction("durationMs") { uri: String -> look(Uri.parse(uri)).durationMs.toDouble() }

    AsyncFunction("prepare") { uri: String, startMs: Double, endMs: Double, outUri: String, shortSide: Int, bitrate: Int, promise: Promise ->
      val source = Uri.parse(uri)
      val out = fileOf(outUri)
      val info = try { look(source) } catch (e: Exception) { fail(promise, out, "ERR_CLIP_FAILED", e); return@AsyncFunction }
      val to = if (info.durationMs > 0) minOf(endMs.toLong(), info.durationMs) else endMs.toLong()
      main.post { start(source, startMs.toLong(), to, info.shortSide, Make(shortSide, bitrate), out, promise) }
    }

    AsyncFunction("cancel") { promise: Promise ->
      main.post { running?.cancel(); stop(); promise.resolve(null) }
    }

    AsyncFunction("saveToGallery") { uri: String, name: String, mime: String -> copyToGallery(fileOf(uri), name, mime) }

    OnDestroy { main.post { closed = true; running?.cancel(); stop() } }
  }
}
