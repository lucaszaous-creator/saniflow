import Foundation
import SaniflowKit

/// Entrada e saída do aplicativo.
///
/// Espelha `RepositorioDeAcesso.kt`. Junta as três peças que a entrada precisa:
/// o servidor, que confere a senha; o cofre, que guarda a credencial; e a
/// sessão, que diz quem está usando o aparelho. A ordem entre elas importa —
/// gravar a sessão antes de guardar a credencial deixaria o aplicativo aberto
/// sem ter como sincronizar.
@MainActor
final class RepositorioDeAcesso {

    /// O que a tela de entrada recebe de volta.
    enum Resultado: Equatable {
        case entrou
        case recusado([ErroDeEntrada])
    }

    private let api: ApiSaniflow
    private let cofre: Cofre
    private let sessao: Sessao
    private let repositorio: Repositorio
    private let banco: BancoLocal

    init(api: ApiSaniflow, cofre: Cofre, sessao: Sessao, repositorio: Repositorio, banco: BancoLocal) {
        self.api = api
        self.cofre = cofre
        self.sessao = sessao
        self.repositorio = repositorio
        self.banco = banco
    }

    /// Entra com e-mail e senha.
    ///
    /// A validação local vem antes da rede: recusar uma senha de seis caracteres
    /// sem sair do aparelho é mais rápido e não expõe o servidor a tentativa que
    /// já se sabe inválida.
    func entrar(_ pedido: PedidoDeEntrada) async -> Resultado {
        let errosLocais = ValidacaoDeEntrada.validar(pedido)
        guard errosLocais.isEmpty else { return .recusado(errosLocais) }

        do {
            let entrada = try await api.entrar(pedido)
            guard cofre.guardar(entrada.credencial) else {
                return .recusado([.servidorIndisponivel])
            }
            do { try banco.ativarConta(entrada.credencial.profissionalId) }
            catch { cofre.limpar(); return .recusado([.servidorIndisponivel]) }
            let token = entrada.credencial.token
            let cliente = ApiSaniflow(base: api.base, token: { token }, sessaoDeRede: api.sessaoDeRede)
            do {
                let dados = try await cliente.baixarSnapshot()
                try ImportadorDeSnapshot.aplicar(dados, em: banco.contêiner.mainContext, profissionalId: entrada.credencial.profissionalId)
            } catch {
                cofre.limpar()
                try? banco.fecharSessao()
                return .recusado([motivo(de: error)])
            }
            sessao.entrar(
                profissionalId: Id(entrada.credencial.profissionalId),
                nome: entrada.nome,
                registroProfissional: entrada.registroProfissional,
                perfil: perfil(de: entrada.perfilBruto)
            )
            if !sessao.perfil.somenteLeitura {
                let atualizado = Repositorio(contexto: banco.contêiner.mainContext, sessao: sessao)
                let sessaoAtual = sessao
                Task { await atualizado.prepararFaixasDeHoje(sessao: sessaoAtual, api: cliente) }
            }
            return .entrou
        } catch {
            return .recusado([motivo(de: error)])
        }
    }

    /// Entrada de demonstração.
    ///
    /// Existe porque o servidor de produção ainda não existe, e sem ela não há
    /// como percorrer o aplicativo. É deliberadamente explícita: um caminho
    /// separado, rotulado na tela, e sem credencial no cofre — não há token de
    /// mentira, e por isso a sincronização não tenta subir nada e falhar em
    /// silêncio.
    ///
    /// Sai quando a autenticação de produção entrar. Está listada como pendência
    /// no `README.md`.
    func entrarEmDemonstracao() -> Resultado {
        do { try banco.ativarDemonstracao() }
        catch { return .recusado([.servidorIndisponivel]) }
        let todos = Repositorio(contexto: banco.contêiner.mainContext).profissionais()
        #if DEBUG
        // Os testes de interface da cozinha entram direto no perfil da equipe.
        let pedido = ProcessInfo.processInfo.environment["SANIFLOW_UI_PERFIL_DEMO"].map(Perfil.recebidoDaApi)
        #else
        let pedido: Perfil? = nil
        #endif
        guard let profissional = todos.first(where: { $0.perfil == pedido }) ?? todos.first else {
            return .recusado([.servidorIndisponivel])
        }
        cofre.limpar()
        sessao.entrar(
            profissionalId: profissional.id,
            nome: profissional.nome,
            registroProfissional: profissional.registroProfissional,
            perfil: profissional.perfil,
            emDemonstracao: true
        )
        return .entrou
    }

    /// Sai.
    ///
    /// Limpa o cofre e a sessão, e não o banco. O que foi registrado em campo e
    /// ainda não subiu continua no aparelho: apagar seria perder etiqueta emitida
    /// e foto de não conformidade porque alguém trocou de turno.
    /// Pessoas da demonstração, para ver o aplicativo com outro perfil.
    func pessoasDaDemonstracao() -> [Profissional] {
        guard sessao.emDemonstracao else { return [] }
        return Repositorio(contexto: banco.contêiner.mainContext).profissionais()
    }

    /// Troca a pessoa da demonstração: a responsável técnica vê agenda, visitas
    /// e ações; a equipe da cozinha, produção, validades e temperaturas. A
    /// unidade é da pessoa, então a escolha de unidade volta a aparecer.
    func trocarPessoaDaDemonstracao(para profissional: Profissional) {
        guard sessao.emDemonstracao else { return }
        sessao.entrar(
            profissionalId: profissional.id,
            nome: profissional.nome,
            registroProfissional: profissional.registroProfissional,
            perfil: profissional.perfil,
            emDemonstracao: true
        )
    }

    func sair() {
        cofre.limpar()
        sessao.sair()
        try? banco.fecharSessao()
    }

    private func motivo(de erro: Error) -> ErroDeEntrada {
        if let falha = erro as? ApiSaniflow.FalhaDeEntrada { return falha.motivo }
        let urlErro = erro as NSError
        if urlErro.domain == NSURLErrorDomain {
            switch urlErro.code {
            case NSURLErrorNotConnectedToInternet,
                 NSURLErrorNetworkConnectionLost,
                 NSURLErrorTimedOut:
                return .semRede
            default:
                return .servidorIndisponivel
            }
        }
        return .servidorIndisponivel
    }

    /// Perfil desconhecido cai no mais restrito.
    ///
    /// Um perfil novo no servidor não pode virar acesso amplo no aplicativo
    /// antigo: quem vê custo de insumo e quem assina laudo é decisão que erra
    /// para o lado seguro.
    private func perfil(de bruto: String) -> Perfil {
        Perfil.recebidoDaApi(bruto)
    }
}
