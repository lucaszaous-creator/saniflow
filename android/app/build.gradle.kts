import java.net.URI

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

android {
    namespace = "br.com.saniflow"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        applicationId = "br.com.saniflow"
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = 1
        versionName = "0.1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // O aparelho grava primeiro e sincroniza depois; a URL é do servidor de
        // sincronização, não da origem dos dados exibidos.
        buildConfigField("String", "API_BASE", "\"https://api.saniflow.com.br\"")
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            val apiDeTeste = providers.gradleProperty("saniflow.apiBase").getOrElse("http://10.0.2.2:8080")
            val uri = URI(apiDeTeste)
            require(uri.userInfo == null && uri.query == null && uri.fragment == null && uri.path in listOf("", "/") &&
                (uri.scheme == "https" || (uri.scheme == "http" && uri.host in setOf("localhost", "127.0.0.1", "10.0.2.2")))) {
                "saniflow.apiBase precisa ser HTTPS ou localhost."
            }
            buildConfigField("String", "API_BASE", "\"${apiDeTeste.trimEnd('/')}\"")
            val portalDeTeste = providers.gradleProperty("saniflow.portalBase").getOrElse("http://10.0.2.2:4173")
            val portal = URI(portalDeTeste)
            require(portal.userInfo == null && portal.query == null && portal.fragment == null && portal.path in listOf("", "/") &&
                (portal.scheme == "https" || (portal.scheme == "http" && portal.host in setOf("localhost", "127.0.0.1", "10.0.2.2")))) {
                "saniflow.portalBase precisa ser HTTPS ou localhost."
            }
            buildConfigField("String", "PORTAL_BASE", "\"${portalDeTeste.trimEnd('/')}\"")
        }
        release {
            buildConfigField("String", "PORTAL_BASE", "\"https://app.saniflow.com.br\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        // Relatório em texto para a integração contínua despejar no log inteiro:
        // a mensagem padrão do Gradle mostra só a primeira falha, e descobrir um
        // erro por rodada é caro. Sem `textOutput`, porque `file("stdout")` não
        // escreve no console — cria um arquivo chamado `stdout` na pasta do
        // módulo.
        textReport = true
        abortOnError = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    /*
     * O esquema do Room é versionado no repositório: sem isso a migração
     * automática não tem como comparar versões, e perder o banco local de um
     * aparelho significa perder registro de campo que ainda não subiu.
     */
    ksp {
        arg("room.schemaLocation", "$projectDir/schemas")
        arg("room.incremental", "true")
    }

    sourceSets["main"].java.srcDir("src/main/kotlin")
    sourceSets["test"].java.srcDir("src/test/kotlin")
    sourceSets["androidTest"].java.srcDir("src/androidTest/kotlin")
    sourceSets["androidTest"].assets.srcDir("$projectDir/schemas")
    sourceSets["test"].resources.srcDir("$projectDir/../../api/test/fixtures")
    sourceSets["androidTest"].assets.srcDir("$projectDir/../../api/test/fixtures")
}

dependencies {
    /*
     * Piso de versão, e não dependência.
     *
     * O aplicativo não usa Fragment em lugar nenhum — é Compose do começo ao
     * fim. Mas alguma biblioteca transitiva traz `androidx.fragment` anterior à
     * 1.3.0, e abaixo dessa versão o `registerForActivityResult` da
     * ComponentActivity não funciona: é por ele que a permissão de notificação é
     * pedida, e sem notificação não existe alerta de validade.
     *
     * Restrição em vez de `implementation`: sobe a versão de quem já a arrasta,
     * sem acrescentar ao aplicativo uma biblioteca que ele não usa.
     */
    constraints {
        implementation(libs.androidx.fragment)
    }

    implementation(libs.saniflow.core)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.activity.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.navigation.compose)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.datastore.preferences)

    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)

    implementation(libs.play.services.location)
    implementation(libs.zxing.core)

    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)

    implementation(libs.ktor.client.okhttp)
    implementation(libs.ktor.client.content.negotiation)
    implementation(libs.ktor.serialization.json)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.turbine)

    androidTestImplementation(libs.androidx.test.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.room.testing)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
