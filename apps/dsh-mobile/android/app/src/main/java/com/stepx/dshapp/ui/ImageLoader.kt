package com.stepx.dshapp.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.widget.ImageView
import com.stepx.dshapp.data.MessageImage
import java.util.concurrent.Executors

object ImageLoader {
    private val cache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int {
            return value.byteCount
        }
    }
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newFixedThreadPool(3) { runnable ->
        Thread(runnable, "dsh-image").apply { isDaemon = true }
    }

    fun load(
        image: MessageImage,
        sessionId: String,
        fetch: (String, String) -> ByteArray,
        imageView: ImageView,
    ) {
        val key = image.attachmentId
        imageView.tag = key
        val cached = cache.get(key)
        if (cached != null) {
            imageView.setImageBitmap(cached)
            return
        }
        imageView.setImageBitmap(null)
        executor.execute {
            val bitmap = runCatching {
                decode(fetch(sessionId, key))
            }.getOrNull()
            if (bitmap != null) cache.put(key, bitmap)
            mainHandler.post {
                if (imageView.tag == key && bitmap != null) {
                    imageView.setImageBitmap(bitmap)
                }
            }
        }
    }

    fun fetch(
        image: MessageImage,
        sessionId: String,
        fetch: (String, String) -> ByteArray,
        callback: (Bitmap?) -> Unit,
    ) {
        val key = image.attachmentId
        val cached = cache.get(key)
        if (cached != null) {
            callback(cached)
            return
        }
        executor.execute {
            val bitmap = runCatching {
                decode(fetch(sessionId, key))
            }.getOrNull()
            if (bitmap != null) cache.put(key, bitmap)
            mainHandler.post { callback(bitmap) }
        }
    }

    private fun decode(bytes: ByteArray): Bitmap? {
        if (bytes.isEmpty()) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / sample > MAX_DIMENSION || bounds.outHeight / sample > MAX_DIMENSION) {
            sample *= 2
        }
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    }

    private const val MAX_DIMENSION = 1600
}
