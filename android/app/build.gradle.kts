plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildVersionCode = (System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1)
val buildVersionName = System.getenv("APP_VERSION_NAME") ?: "1.1.$buildVersionCode"

android {
    namespace = "com.matcha0x2a.webpush"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.matcha0x2a.webpush"
        minSdk = 26
        targetSdk = 34
        versionCode = buildVersionCode
        versionName = buildVersionName
    }

    signingConfigs {
        create("testRelease") {
            storeFile = file("test-release.keystore")
            storePassword = "webpush123"
            keyAlias = "webpush"
            keyPassword = "webpush123"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("testRelease")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("org.unifiedpush.android:connector:3.3.6")
}
