plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePath = System.getenv("TOA_KEYSTORE_PATH")
val keystorePassword = System.getenv("TOA_KEYSTORE_PASSWORD")
val keyAliasName = System.getenv("TOA_KEY_ALIAS")
val keyPasswordVal = System.getenv("TOA_KEY_PASSWORD")
val hasReleaseSigning = !keystorePath.isNullOrBlank()
    && !keystorePassword.isNullOrBlank()
    && !keyAliasName.isNullOrBlank()
    && !keyPasswordVal.isNullOrBlank()
    && file(keystorePath).exists()

android {
    namespace = "id.or.ppmawar.toa"
    compileSdk = 35

    defaultConfig {
        applicationId = "id.or.ppmawar.toa"
        minSdk = 24
        targetSdk = 35
        versionCode = (System.getenv("TOA_VERSION_CODE")?.toIntOrNull() ?: 10)
        versionName = (System.getenv("TOA_VERSION_NAME") ?: "1.3.1")
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                keyAlias = keyAliasName
                keyPassword = keyPasswordVal
            }
        }
    }

    buildTypes {
        debug {
            isDebuggable = true
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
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
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.2.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-sse:4.12.0")
}
