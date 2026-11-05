import java.net.URI
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

// A chave de upload pertence ao titular da conta Play. Nunca use a chave debug
// nem gere outra chave implicitamente para uma atualização existente.
val signingFilePath = providers.environmentVariable("SANIFLOW_SIGNING_PROPERTIES").orNull
val signingProperties = Properties()
if (signingFilePath != null) {
    val signingFile = File(signingFilePath)
    require(signingFile.isAbsolute && signingFile.isFile &&
        !signingFile.canonicalFile.toPath().startsWith(rootDir.parentFile.canonicalFile.toPath())) {
        "SANIFLOW_SIGNING_PROPERTIES deve apontar para um arquivo existente fora do repositório."
    }
    signingFile.inputStream().use { signingProperties.load(it) }
}
fun signingValue(key: String, environment: String): String? =
    providers.environmentVariable(environment).orNull ?: signingProperties.getProperty(key)

val signingValues = mapOf(
    "storeFile" to signingValue("storeFile", "SANIFLOW_KEYSTORE_PATH"),
    "storePassword" to signingValue("storePassword", "SANIFLOW_KEYSTORE_PASSWORD"),
    "keyAlias" to signingValue("keyAlias", "SANIFLOW_KEY_ALIAS"),
    "keyPassword" to signingValue("keyPassword", "SANIFLOW_KEY_PASSWORD")
)
val signingConfigured = signingValues.values.all { !it.isNullOrBlank() }
require(signingValues.values.all { it == null } || signingConfigured) {
    "Assinatura incompleta: forneça storeFile, storePassword, keyAlias e keyPassword via ambiente ou arquivo externo."
}
if (signingConfigured) {
    require(!gradle.startParameter.isConfigurationCacheRequested) {
        "Builds com credenciais de assinatura exigem --no-configuration-cache para não persistir senhas no cache."
    }
    val keystore = File(signingValues.getValue("storeFile")!!)
    require(keystore.isAbsolute && keystore.isFile &&
        !keystore.canonicalFile.toPath().startsWith(rootDir.parentFile.canonicalFile.toPath())) {
        "O keystore de upload deve existir fora do repositório, com caminho absoluto."
    }
}
val requireSigning = providers.gradleProperty("saniflow.requireReleaseSigning").orNull
require(requireSigning == null || requireSigning in setOf("true", "false")) {
    "saniflow.requireReleaseSigning aceita somente true ou false."
}
require(requireSigning != "true" || signingConfigured) {
    "A distribuição assinada exige a chave de upload existente; nenhuma assinatura release foi configurada."
}
val releaseVersionCode = providers.gradleProperty("saniflow.versionCode").getOrElse("1").toIntOrNull()
require(releaseVersionCode != null && releaseVersionCode in 1..2100000000) {
    "saniflow.versionCode deve ser um inteiro positivo até 2100000000."
}
val releaseVersionName = providers.gradleProperty("saniflow.versionName").getOrElse("0.1.0")
require(releaseVersionName.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,49}"))) {
    "saniflow.versionName inválido."
}
fun releaseOrigin(property: String, fallback: String): String {
    val origin = providers.gradleProperty(property).getOrElse(fallback)
    val uri = URI(origin)
    require(uri.scheme == "https" && !uri.host.isNullOrBlank() &&
        uri.host !in setOf("localhost", "127.0.0.1", "10.0.2.2") && uri.userInfo == null &&
        uri.query == null && uri.fragment == null && uri.path in listOf("", "/")) {
        "$property precisa ser uma origem HTTPS pública, sem credenciais ou caminho."
    }
    return origin.trimEnd('/')
}
// Nome do pacote na loja. O padrão é o do Bopra; a publicação no Play usa o
// pacote do cadastro já aprovado (docs/play-store.md), que não muda depois.
val pacoteDoApp = providers.gradleProperty("saniflow.applicationId").getOrElse("br.com.bopra")
require(pacoteDoApp.matches(Regex("[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+"))) {
    "saniflow.applicationId inválido: use letras minúsculas, números e pontos (ex.: br.com.bopra)."
}
val releaseApiBase = releaseOrigin("saniflow.releaseApiBase", "https://api.bopra.com.br")
val releasePortalBase = releaseOrigin("saniflow.releasePortalBase", "https://app.bopra.com.br")

android {
    namespace = "br.com.bopra"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        applicationId = pacoteDoApp
        minSdk = libs.versions.minSdk.get().toInt()
        targetSdk = libs.versions.targetSdk.get().toInt()
        versionCode = releaseVersionCode!!
        versionName = releaseVersionName

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // O aparelho grava primeiro e sincroniza depois; a URL é do servidor de
        // sincronização, não da origem dos dados exibidos.
        buildConfigField("String", "API_BASE", "\"$releaseApiBase\"")
    }

    if (signingConfigured) {
        signingConfigs.create("upload") {
            storeFile = File(signingValues.getValue("storeFile")!!)
            storePassword = signingValues.getValue("storePassword")
            keyAlias = signingValues.getValue("keyAlias")
            keyPassword = signingValues.getValue("keyPassword")
        }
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
            // A entrada de demonstração existe só aqui: os testes instrumentados e as
            // capturas rodam o debug. A loja nunca a oferece (decisão de 05/11/2026,
            // EntradaDeDemonstracao.kt). O APK de debug que vai para quem testa com
            // um servidor de verdade (apk-cliente.yml) desliga com
            // -Psaniflow.demonstracao=false.
            val demonstracaoNoDebug = providers.gradleProperty("saniflow.demonstracao").getOrElse("true")
            require(demonstracaoNoDebug in setOf("true", "false")) { "saniflow.demonstracao aceita somente true ou false." }
            buildConfigField("boolean", "DEMONSTRACAO", demonstracaoNoDebug)
        }
        release {
            buildConfigField("String", "PORTAL_BASE", "\"$releasePortalBase\"")
            buildConfigField("boolean", "DEMONSTRACAO", "false")
            if (signingConfigured) signingConfig = signingConfigs.getByName("upload")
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
    // Conteúdo compartilhado com o portal (legislação e outros catálogos JSON), sem segunda cópia (api/test/legislacao.test.js).
    sourceSets["main"].assets.srcDir("$projectDir/../../site/portal/dados")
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
