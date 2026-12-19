package com.taskel.wear.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 端末秘密と一覧キャッシュの保存。
 * 端末秘密（32 バイト乱数の hex 文字列）は Android Keystore の AES-GCM 鍵で
 * 暗号化して SharedPreferences に置く（非機能要件「Keystore で暗号化して保存」）。
 */
object DeviceStore {
    private const val PREFS = "taskel_wear"
    private const val KEY_SECRET_CIPHER = "device_secret_cipher"
    private const val KEY_TODAY_CACHE = "today_cache_json"
    private const val KEY_TODAY_CACHE_AT = "today_cache_at"
    private const val KEY_FCM_TOKEN = "fcm_token"
    private const val KEY_FCM_REGISTERED = "fcm_token_registered"
    private const val KEYSTORE_ALIAS = "taskel_wear_device_secret"
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val GCM_TAG_BITS = 128

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // ---- 端末秘密 ----

    /** 新しい端末秘密（32 バイト乱数の hex、64 文字）を作る。保存はしない。 */
    fun generateSecret(): String {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /** 端末秘密文字列の SHA-256 hex（サーバーの hashDeviceSecret と同じ計算）。 */
    fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    fun saveSecret(context: Context, secret: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val encrypted = cipher.doFinal(secret.toByteArray(Charsets.UTF_8))
        val payload = cipher.iv + encrypted
        prefs(context).edit()
            .putString(KEY_SECRET_CIPHER, Base64.encodeToString(payload, Base64.NO_WRAP))
            .apply()
    }

    fun loadSecret(context: Context): String? {
        val stored = prefs(context).getString(KEY_SECRET_CIPHER, null) ?: return null
        return runCatching {
            val payload = Base64.decode(stored, Base64.NO_WRAP)
            val iv = payload.copyOfRange(0, 12)
            val body = payload.copyOfRange(12, payload.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
            String(cipher.doFinal(body), Charsets.UTF_8)
        }.getOrNull()
    }

    /** 連携解除（サーバー 401）時に呼ぶ。S-05 へ戻る。 */
    fun clearSecret(context: Context) {
        prefs(context).edit()
            .remove(KEY_SECRET_CIPHER)
            .remove(KEY_TODAY_CACHE)
            .remove(KEY_TODAY_CACHE_AT)
            .putBoolean(KEY_FCM_REGISTERED, false)
            .apply()
    }

    fun isPaired(context: Context): Boolean = loadSecret(context) != null

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(KEYSTORE_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return generator.generateKey()
    }

    // ---- 一覧キャッシュ（オフライン表示用。中身はタスク名だけなので平文で持つ） ----

    fun saveTodayCache(context: Context, json: String, fetchedAt: Long) {
        prefs(context).edit()
            .putString(KEY_TODAY_CACHE, json)
            .putLong(KEY_TODAY_CACHE_AT, fetchedAt)
            .apply()
    }

    fun loadTodayCache(context: Context): Pair<String, Long>? {
        val json = prefs(context).getString(KEY_TODAY_CACHE, null) ?: return null
        val at = prefs(context).getLong(KEY_TODAY_CACHE_AT, 0L)
        return json to at
    }

    // ---- FCM トークン ----

    fun saveFcmToken(context: Context, token: String) {
        prefs(context).edit()
            .putString(KEY_FCM_TOKEN, token)
            .putBoolean(KEY_FCM_REGISTERED, false)
            .apply()
    }

    fun fcmToken(context: Context): String? = prefs(context).getString(KEY_FCM_TOKEN, null)

    fun markFcmRegistered(context: Context, token: String) {
        prefs(context).edit()
            .putString(KEY_FCM_TOKEN, token)
            .putBoolean(KEY_FCM_REGISTERED, true)
            .apply()
    }

    fun isFcmRegistered(context: Context): Boolean =
        prefs(context).getBoolean(KEY_FCM_REGISTERED, false)
}
