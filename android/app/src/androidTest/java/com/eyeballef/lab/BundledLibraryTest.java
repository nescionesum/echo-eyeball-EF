package com.eyeballef.lab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import android.util.Log;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Run on a device or emulator in airplane mode, right after installation. */
@RunWith(AndroidJUnit4.class)
public class BundledLibraryTest {

    /** Limit for each step. Raise it for an emulator without hardware acceleration: -e stepSeconds 900 */
    private static final long STEP_SECONDS = Long.parseLong(InstrumentationRegistry.getArguments().getString("stepSeconds", "120"));

    private static String js(ActivityScenario<MainActivity> scenario, String code) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> out = new AtomicReference<>("null");
        scenario.onActivity(a -> a.getBridge().getWebView().evaluateJavascript(code, v -> { out.set(v); done.countDown(); }));
        assertTrue("The WebView did not answer", done.await(STEP_SECONDS, TimeUnit.SECONDS));
        return out.get();
    }

    private static void waitFor(ActivityScenario<MainActivity> s, String what, String condition) throws InterruptedException {
        long end = System.currentTimeMillis() + STEP_SECONDS * 1000;
        while (System.currentTimeMillis() < end) {
            if ("true".equals(js(s, "!!(" + condition + ")"))) { Log.i("BundledLibraryTest", "Passed: " + what); return; }
            Thread.sleep(500);
        }
        assertEquals(what, "true", js(s, "document.body.innerText"));
    }

    @Test
    public void playsAndSeeksBundledClips() throws Exception {
        try (ActivityScenario<MainActivity> s = ActivityScenario.launch(MainActivity.class)) {
            waitFor(s, "The case list loads", "document.querySelector('.mode a')");
            js(s, "location.hash='#/explore'");
            waitFor(s, "A clip shows a picture", "document.querySelector('video')?.videoWidth > 0");
            js(s, "(()=>{const v=document.querySelector('video');v.pause();v.currentTime=v.duration*0.7})()");
            waitFor(s, "Seeking works", "Math.abs(document.querySelector('video').currentTime/document.querySelector('video').duration-0.7)<0.05 && !document.querySelector('video').seeking");
            js(s, "document.querySelector('[aria-label=\"Offline use\"]').click()");
            waitFor(s, "The offline panel opens", "[...document.querySelectorAll('dialog button')].some(b=>b.textContent==='Check all files')");
            js(s, "[...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Check all files').click()");
            waitFor(s, "Every bundled file matches its checksum", "document.querySelector('dialog').innerText.includes('passed verification')");
            assertNotEquals("null", js(s, "document.title"));
        }
    }
}
