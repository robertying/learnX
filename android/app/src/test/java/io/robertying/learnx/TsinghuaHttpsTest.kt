package io.robertying.learnx

import java.lang.reflect.Proxy
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TsinghuaHttpsTest {
    private val signIn = "https://zhjw.cic.tsinghua.edu.cn/j_acegi_login.do?url=/&ticket=t".toHttpUrl()

    @Test
    fun recognizesTsinghuaHosts() {
        assertTrue(TsinghuaHttps.isTsinghuaHost("tsinghua.edu.cn"))
        assertTrue(TsinghuaHttps.isTsinghuaHost("zhjw.cic.tsinghua.edu.cn"))
        assertFalse(TsinghuaHttps.isTsinghuaHost("nottsinghua.edu.cn"))
        assertFalse(TsinghuaHttps.isTsinghuaHost("tsinghua.edu.cn.example.com"))
    }

    @Test
    fun upgradesTheRegistrarSignInRedirect() {
        assertEquals(
            "https://zhjw.cic.tsinghua.edu.cn/",
            TsinghuaHttps.upgradedLocation(signIn, "http://zhjw.cic.tsinghua.edu.cn/").toString(),
        )
    }

    @Test
    fun keepsPathQueryAndOtherPorts() {
        assertEquals(
            "https://learn.tsinghua.edu.cn/f/a?b=c",
            TsinghuaHttps.upgradedLocation(signIn, "http://learn.tsinghua.edu.cn:80/f/a?b=c").toString(),
        )
        assertEquals(
            "https://id.tsinghua.edu.cn:8080/x",
            TsinghuaHttps.upgradedLocation(signIn, "http://id.tsinghua.edu.cn:8080/x").toString(),
        )
    }

    @Test
    fun leavesOtherRedirectsAlone() {
        assertNull(TsinghuaHttps.upgradedLocation(signIn, "/"))
        assertNull(TsinghuaHttps.upgradedLocation(signIn, "https://zhjw.cic.tsinghua.edu.cn/"))
        assertNull(TsinghuaHttps.upgradedLocation(signIn, "http://example.com/"))
        assertNull(TsinghuaHttps.upgradedLocation("http://example.com/".toHttpUrl(), "/next"))
    }

    @Test
    fun resolvesRelativeRedirectsFromAnHttpPage() {
        assertEquals(
            "https://zhjw.cic.tsinghua.edu.cn/next",
            TsinghuaHttps.upgradedLocation("http://zhjw.cic.tsinghua.edu.cn/a".toHttpUrl(), "/next").toString(),
        )
    }

    /** A chain whose network answers every request with [code] and [location]. */
    private fun chain(url: String, code: Int, location: String?): Interceptor.Chain {
        val request = Request.Builder().url(url).build()
        return Proxy.newProxyInstance(
            javaClass.classLoader,
            arrayOf(Interceptor.Chain::class.java),
        ) { _, method, args ->
            when (method.name) {
                "request" -> request
                "proceed" ->
                    Response.Builder()
                        .request(args[0] as Request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(code)
                        .message("")
                        .apply { location?.let { header("Location", it) } }
                        .build()
                else -> throw UnsupportedOperationException(method.name)
            }
        } as Interceptor.Chain
    }

    /** What the registrar answers the sign-in with on campus (issue 1870). */
    @Test
    fun followsTheCampusZhjwSignInRedirectOverHttps() {
        val response =
            TsinghuaHttps.redirects.intercept(
                chain(signIn.toString(), 302, "http://zhjw.cic.tsinghua.edu.cn/"),
            )
        assertEquals(302, response.code)
        assertEquals("https://zhjw.cic.tsinghua.edu.cn/", response.header("Location"))
    }

    @Test
    fun interceptorLeavesOtherResponsesAlone() {
        val toOtherHost =
            TsinghuaHttps.redirects.intercept(chain(signIn.toString(), 302, "http://example.com/"))
        assertEquals("http://example.com/", toOtherHost.header("Location"))
        val notRedirect =
            TsinghuaHttps.redirects.intercept(chain(signIn.toString(), 200, "http://zhjw.cic.tsinghua.edu.cn/"))
        assertEquals("http://zhjw.cic.tsinghua.edu.cn/", notRedirect.header("Location"))
    }
}
