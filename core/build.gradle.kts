import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm") version "2.0.21"
    `java-library`
}

group = "br.com.saniflow"
version = "0.1.0"

/*
 * Alvo 17: é o bytecode que o Android Gradle Plugin consome sem desaçucaramento
 * extra. O JDK que compila pode ser mais novo — o que precisa ser estável é a
 * saída, não a máquina de quem constrói.
 */
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        freeCompilerArgs.add("-Xjvm-default=all")
    }
}

dependencies {
    testImplementation(kotlin("test"))
}

/*
 * Catálogo do Plano APPCC: um arquivo só, servido pelo portal
 * (site/portal/dados/appcc.json) e empacotado aqui como /appcc/appcc.json.
 * Assim o app e o portal geram o plano do mesmo conteúdo, sem cópia.
 */
tasks.processResources {
    from("../site/portal/dados") {
        include("appcc.json")
        into("appcc")
    }
    // Modelos do Manual de Boas Práticas e dos POPs (G3), no mesmo esquema.
    from("../site/portal/dados") {
        include("boas-praticas.json")
        into("boaspraticas")
    }
}

tasks.test {
    useJUnitPlatform()
    testLogging {
        events("passed", "failed", "skipped")
    }
}
