package io.robertying.learnx

import android.content.Context
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.HttpUrl
import okhttp3.Interceptor

/**
 * Follows a redirect to plain http on a Tsinghua server over https instead. On campus the
 * registrar's sign-in (zhjw.cic.tsinghua.edu.cn/j_acegi_login.do) redirects to
 * http://zhjw.cic.tsinghua.edu.cn/, which the network security config refuses; the same address
 * answers over https. Off campus, WebVPN rewrites such redirects itself. iOS does the same in
 * TsinghuaHttps.swift.
 */
object TsinghuaHttps {
    fun isTsinghuaHost(host: String) = host == "tsinghua.edu.cn" || host.endsWith(".tsinghua.edu.cn")

    /** Where a redirect to [location] from [requestUrl] should go instead, or null to follow it as is. */
    fun upgradedLocation(requestUrl: HttpUrl, location: String): HttpUrl? {
        val target = requestUrl.resolve(location) ?: return null
        if (target.scheme != "http" || !isTsinghuaHost(target.host)) {
            return null
        }
        // A default port (80) becomes https's default; any other stays.
        return target.newBuilder().scheme("https").build()
    }

    /** A network interceptor, so it sees every redirect OkHttp follows. */
    val redirects = Interceptor { chain ->
        val response = chain.proceed(chain.request())
        val location = response.header("Location")
        val upgraded =
            if (response.isRedirect && location != null) {
                upgradedLocation(response.request.url, location)
            } else {
                null
            }
        if (upgraded == null) {
            response
        } else {
            response.newBuilder().header("Location", upgraded.toString()).build()
        }
    }

    /** Call before React Native starts: its fetch (and expo/fetch) build their clients from this. */
    fun install(context: Context) {
        OkHttpClientProvider.setOkHttpClientFactory {
            OkHttpClientProvider.createClientBuilder(context).addNetworkInterceptor(redirects).build()
        }
    }
}
