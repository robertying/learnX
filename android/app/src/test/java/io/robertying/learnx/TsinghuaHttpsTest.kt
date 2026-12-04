package io.robertying.learnx

import okhttp3.HttpUrl.Companion.toHttpUrl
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
}
