# The JavaScript bridge is called by name from the page.
-keepclassmembers class com.ahmad6807.handwritten.MainActivity$BlobBridge {
    public *;
}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
