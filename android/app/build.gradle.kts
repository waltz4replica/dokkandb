plugins {
    id("com.android.application") // AGP 9 ya incluye Kotlin
}

android {
    namespace = "com.dokkanbot"
    compileSdk = 37       // Android 17

    defaultConfig {
        applicationId = "com.dokkanbot"
        minSdk = 30          // Android 11: el servicio de accesibilidad puede hacer capturas
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    // Firma: si existe la variable DOKKANBOT_KEYSTORE (ruta a un .keystore, la pone GitHub desde un secreto),
    // se usa esa clave fija para que el APK se pueda actualizar encima. Si no, la clave de depuración del equipo.
    val almacenFirma = System.getenv("DOKKANBOT_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }
    signingConfigs {
        if (almacenFirma != null) {
            create("dokkanbot") {
                storeFile = almacenFirma
                storePassword = System.getenv("DOKKANBOT_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("DOKKANBOT_KEY_ALIAS") ?: "dokkanbot"
                keyPassword = System.getenv("DOKKANBOT_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (almacenFirma != null) signingConfig = signingConfigs.getByName("dokkanbot")
        }
        getByName("release") {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/DEPENDENCIES", "META-INF/LICENSE*", "META-INF/NOTICE*",
                "META-INF/*.version", "META-INF/versions/9/OSGI-INF/MANIFEST.MF", "META-INF/INDEX.LIST",
                "META-INF/native-image/**",
            )
        }
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation(project(":core"))
    // Material 3 (Material You): el aspecto actual de Android, con colores sacados del fondo de pantalla
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
}
