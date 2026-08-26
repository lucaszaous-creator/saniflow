pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "Saniflow"

/*
 * O núcleo de domínio vive fora de `android/` porque não é código de Android:
 * é a regra de negócio que o aplicativo iOS também precisa cumprir, e mantê-la
 * em um módulo Kotlin puro impede que dependência de plataforma se infiltre nela.
 * A inclusão como build composta substitui a dependência `br.com.saniflow:core`
 * pelo projeto local, sem publicar nada em repositório.
 */
includeBuild("../core")

include(":app")
