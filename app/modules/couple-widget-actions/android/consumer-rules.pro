# QA R17-01: Glance creates ActionCallback classes by reflection (Class.getDeclaredConstructor()).
# Without this, R8 strips the no-arg constructor in release builds and widget taps do nothing
# ("NoSuchMethodException: SendHeartAction.<init> []").
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }
