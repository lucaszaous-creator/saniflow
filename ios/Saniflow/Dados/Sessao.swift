import Foundation
import Observation
import SaniflowKit

/// Sessão do aparelho.
///
/// Guarda quem está usando, em qual unidade e quando foi a última sincronização.
/// O token de acesso não fica aqui: credencial vai para o Keychain, porque
/// `UserDefaults` é um arquivo em disco e um celular de cozinha é perdido,
/// emprestado e roubado com frequência.
///
/// Os campos ficam no grupo compartilhado com a extensão, e não no domínio
/// privado do aplicativo: é por ele que o widget sabe qual unidade mostrar sem
/// abrir o aplicativo.
@Observable
@MainActor
final class Sessao {

    static let grupo = "group.br.com.bopra"

    private enum Chave {
        static let profissionalId = "profissional_id"
        static let profissionalNome = "profissional_nome"
        static let profissionalRegistro = "profissional_registro"
        static let perfil = "perfil"
        static let unidadeAtual = "unidade_atual"
        static let nomeDaUnidadeAtual = "unidade_atual_nome"
        static let ultimaSincronizacao = "ultima_sincronizacao"
        static let impressoraPadrao = "impressora_padrao"
        static let dadosDeDemonstracao = "dados_de_demonstracao"
        static let sessaoDeDemonstracao = "sessao_de_demonstracao"
        static let preparoConcluido = "preparo_concluido"
    }

    private let armazenamento: UserDefaults

    private(set) var profissionalId: Id?
    private(set) var nome: String = ""
    private(set) var registroProfissional: String?
    private(set) var perfil: Perfil = .cliente
    private(set) var unidadeAtual: Id?
    private(set) var nomeDaUnidadeAtual: String = ""
    private(set) var ultimaSincronizacao: Date?
    private(set) var impressoraPadrao: String?
    private(set) var dadosDeDemonstracao = false
    private(set) var emDemonstracao = false
    private(set) var preparoConcluido = false

    var autenticado: Bool { profissionalId != nil }
    var temUnidade: Bool { unidadeAtual != nil }

    init(
        armazenamento: UserDefaults = UserDefaults(suiteName: Sessao.grupo) ?? .standard,
        demonstracaoDisponivel: Bool = EntradaDeDemonstracao.disponivel
    ) {
        self.armazenamento = armazenamento
        recarregar()
        // A versão da App Store não tem demonstração: uma sessão de demonstração
        // gravada antes volta para a entrada.
        if EntradaDeDemonstracao.encerrarSessaoAntiga(
            emDemonstracao: emDemonstracao, demonstracaoDisponivel: demonstracaoDisponivel
        ) {
            sair()
        }
    }

    private func recarregar() {
        profissionalId = armazenamento.string(forKey: Chave.profissionalId).map(Id.init)
        nome = armazenamento.string(forKey: Chave.profissionalNome) ?? ""
        registroProfissional = armazenamento.string(forKey: Chave.profissionalRegistro)
        perfil = armazenamento.string(forKey: Chave.perfil)
            .map(Perfil.recebidoDaApi) ?? .cliente
        unidadeAtual = armazenamento.string(forKey: Chave.unidadeAtual).map(Id.init)
        nomeDaUnidadeAtual = armazenamento.string(forKey: Chave.nomeDaUnidadeAtual) ?? ""
        let sincronizacao = armazenamento.double(forKey: Chave.ultimaSincronizacao)
        ultimaSincronizacao = sincronizacao > 0 ? Date(timeIntervalSince1970: sincronizacao) : nil
        impressoraPadrao = armazenamento.string(forKey: Chave.impressoraPadrao)
        dadosDeDemonstracao = armazenamento.bool(forKey: Chave.dadosDeDemonstracao)
        emDemonstracao = armazenamento.bool(forKey: Chave.sessaoDeDemonstracao)
        preparoConcluido = armazenamento.bool(forKey: Chave.preparoConcluido)
    }

    func entrar(profissionalId: Id, nome: String, registroProfissional: String?, perfil: Perfil, emDemonstracao: Bool = false) {
        // Unidade, impressora e estado da fila pertencem à conta anterior.
        if self.profissionalId != profissionalId || self.emDemonstracao != emDemonstracao {
            [Chave.unidadeAtual, Chave.nomeDaUnidadeAtual, Chave.ultimaSincronizacao,
             Chave.impressoraPadrao].forEach(armazenamento.removeObject(forKey:))
        }
        armazenamento.set(profissionalId.valor, forKey: Chave.profissionalId)
        armazenamento.set(nome, forKey: Chave.profissionalNome)
        armazenamento.set(registroProfissional, forKey: Chave.profissionalRegistro)
        armazenamento.set(perfil.rawValue, forKey: Chave.perfil)
        armazenamento.set(emDemonstracao, forKey: Chave.sessaoDeDemonstracao)
        recarregar()
    }

    func escolherUnidade(_ unidadeId: Id, nome: String) {
        armazenamento.set(unidadeId.valor, forKey: Chave.unidadeAtual)
        armazenamento.set(nome, forKey: Chave.nomeDaUnidadeAtual)
        recarregar()
    }

    /// Solta a unidade atual, sem sair da sessão.
    ///
    /// É o que a faixa da tela inicial faz: o `PortaoDeAcesso` volta a mostrar a
    /// escolha de unidade, como no Android, onde `aoTrocarUnidade` navega para
    /// `Rotas.ESCOLHA_DE_UNIDADE`. Quem está logado continua logado — trocar de
    /// cozinha não é trocar de pessoa.
    func trocarDeUnidade() {
        [Chave.unidadeAtual, Chave.nomeDaUnidadeAtual].forEach(armazenamento.removeObject(forKey:))
        recarregar()
    }

    func registrarSincronizacao(em data: Date) {
        armazenamento.set(data.timeIntervalSince1970, forKey: Chave.ultimaSincronizacao)
        recarregar()
    }

    func definirImpressoraPadrao(_ identificador: String?) {
        armazenamento.set(identificador, forKey: Chave.impressoraPadrao)
        recarregar()
    }

    func marcarDadosDeDemonstracao() {
        armazenamento.set(true, forKey: Chave.dadosDeDemonstracao)
        recarregar()
    }

    /// Marca que a tela de preparo já foi mostrada.
    ///
    /// Fica em disco e não em memória: insistir na permissão a cada abertura é
    /// como um aplicativo ensina a pessoa a tocar em "negar" sem ler. Quem
    /// recusou revê o pedido nos Ajustes, quando quiser.
    func concluirPreparo() {
        armazenamento.set(true, forKey: Chave.preparoConcluido)
        recarregar()
    }

    /// Sair não apaga o banco local.
    ///
    /// Se houver registro de campo ainda não sincronizado, apagar seria destruir
    /// evidência que ninguém mais tem. A sessão é limpa, os dados ficam, e a
    /// próxima entrada do mesmo profissional reencontra a fila onde parou.
    func sair() {
        UserDefaults(suiteName: ResumoParaWidget.grupo)?.removeObject(forKey: ResumoParaWidget.chave)
        [
            Chave.profissionalId, Chave.profissionalNome, Chave.profissionalRegistro,
            Chave.perfil, Chave.sessaoDeDemonstracao, Chave.unidadeAtual, Chave.nomeDaUnidadeAtual,
            Chave.ultimaSincronizacao, Chave.impressoraPadrao
        ].forEach(armazenamento.removeObject(forKey:))
        recarregar()
    }

    /// Autoria do registro que está sendo feito agora.
    ///
    /// Todo registro do produto carrega autor, data, hora e — quando disponível —
    /// localização. Montar isso em um lugar só evita que uma tela esqueça um dos
    /// campos e produza um registro que não se sustenta na inspeção.
    func autoria(onde: Coordenada? = nil, em: Date = .now) -> Autoria {
        Autoria(
            profissionalId: profissionalId ?? Id("nao-identificado"),
            nome: nome.isEmpty ? "Equipe da cozinha" : nome,
            registroProfissional: registroProfissional,
            em: em,
            onde: onde
        )
    }
}
