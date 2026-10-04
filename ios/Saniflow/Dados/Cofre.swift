import Foundation
import SaniflowKit
import Security

/// Onde a credencial fica.
///
/// Keychain, e não `UserDefaults`: preferência é um arquivo em disco, e celular
/// de cozinha é perdido, emprestado e roubado com frequência. O item é gravado
/// com `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` — depois do primeiro
/// desbloqueio o aplicativo alcança a credencial mesmo com a tela travada, que é
/// o que a sincronização de fundo precisa, e o item não viaja em backup para
/// outro aparelho.
///
/// Espelha `CofreDeCredencial.kt` no Android, que guarda a mesma coisa cifrada
/// com uma chave do Keystore.
struct Cofre {

    private let servico: String
    private let conta = "credencial"

    init(servico: String = "br.com.saniflow") {
        self.servico = servico
    }

    /// Guarda a credencial, substituindo a anterior.
    ///
    /// `SecItemAdd` depois de `SecItemDelete`, e não `SecItemUpdate`: apagar e
    /// gravar é uma operação só de raciocinar, e o caso de "não existia ainda"
    /// não precisa de um caminho separado.
    @discardableResult
    func guardar(_ credencial: Credencial) -> Bool {
        guard let dados = try? JSONEncoder().encode(credencial) else { return false }
        limpar()

        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servico,
            kSecAttrAccount as String: conta,
            kSecValueData as String: dados,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemAdd(item as CFDictionary, nil)
        #if DEBUG
        if status != errSecSuccess {
            NSLog("Saniflow Keychain: falha ao gravar credencial (OSStatus %d).", status)
        }
        #endif
        return status == errSecSuccess
    }

    /// Devolve a credencial guardada, ou nulo.
    ///
    /// Item ilegível é tratado como ausente e o cofre é limpo. Uma credencial
    /// gravada por uma versão anterior do aplicativo, com outro formato, não
    /// pode virar uma sessão meio aberta — vira um pedido de entrada.
    func ler() -> Credencial? {
        let consulta: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servico,
            kSecAttrAccount as String: conta,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var resultado: AnyObject?
        guard SecItemCopyMatching(consulta as CFDictionary, &resultado) == errSecSuccess,
              let dados = resultado as? Data
        else { return nil }

        guard let credencial = try? JSONDecoder().decode(Credencial.self, from: dados) else {
            limpar()
            return nil
        }
        return credencial
    }

    func limpar() {
        SecItemDelete([
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servico,
            kSecAttrAccount as String: conta
        ] as CFDictionary)
    }

    /// Token válido agora, ou nulo.
    ///
    /// Nulo aqui é correto, e não falha: significa sessão de demonstração ou
    /// credencial vencida, e nos dois casos a sincronização não deve subir nada
    /// em vez de subir com um token que o servidor vai recusar.
    func tokenValido(em agora: Date = .now) -> String? {
        guard let credencial = ler(), credencial.valida(em: agora) else { return nil }
        return credencial.token
    }
}
