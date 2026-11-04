package br.com.saniflow.dados.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import java.util.concurrent.ConcurrentHashMap

/**
 * Banco local do aparelho.
 *
 * Sem `fallbackToDestructiveMigration`. A opção existe e é tentadora, mas aqui
 * ela significaria apagar registro de campo que ainda não subiu — etiqueta
 * emitida, foto de não conformidade, medição de câmara. Migração quebrada tem
 * que falhar alto, na atualização, e não sumir com evidência sanitária em
 * silêncio.
 */
@Database(
    entities = [
        VersaoDeRegistroEntidade::class,
        RelatorioArquivadoEntidade::class,
        UnidadeEntidade::class,
        ProfissionalEntidade::class,
        ProdutoEntidade::class,
        EquipamentoEntidade::class,
        LocalEntidade::class,
        LoteEntidade::class,
        MovimentoEntidade::class,
        MedicaoEntidade::class,
        ResfriamentoEntidade::class,
        RoteiroEntidade::class,
        VisitaEntidade::class,
        RespostaEntidade::class,
        NaoConformidadeEntidade::class,
        AnexoEntidade::class,
        DocumentoEntidade::class,
        CompromissoEntidade::class,
        InsumoEntidade::class,
        FichaEntidade::class,
        ImpressoraEntidade::class,
        TrabalhoDeImpressaoEntidade::class,
        ItemDeImpressaoEntidade::class,
        AlteracaoPendenteEntidade::class,
        EventoDeTrilhaEntidade::class,
        FaixaDeSequencialEntidade::class,
        OcorrenciaEntidade::class
    ],
    version = 18,
    exportSchema = true
)
@TypeConverters(Conversores::class)
abstract class BancoLocal : RoomDatabase() {

    abstract fun cadastroDao(): CadastroDao
    abstract fun loteDao(): LoteDao
    abstract fun temperaturaDao(): TemperaturaDao
    abstract fun visitaDao(): VisitaDao
    abstract fun anexoDao(): AnexoDao
    abstract fun impressaoDao(): ImpressaoDao
    abstract fun sincronizacaoDao(): SincronizacaoDao
    abstract fun ocorrenciaDao(): OcorrenciaDao

    companion object {
        /**
         * Modelos de visita versionados, itens tipados e arquivamento.
         *
         * Roteiro antigo vira publicado: estava em uso. A RDC 216 é marcada como
         * do sistema para nunca ser oferecida à edição.
         */
        /**
         * Ocorrências e reclamações (G8): tabela nova, sem tocar nas outras.
         *
         * O SQL é o mesmo que o Room gera para [OcorrenciaEntidade]
         * (schemas/…/16.json); `MigracaoDasOcorrenciasTest` confere os dois.
         */
        val SQL_15_16 = listOf(
            "CREATE TABLE IF NOT EXISTS `ocorrencia` (`id` TEXT NOT NULL, `unidadeId` TEXT NOT NULL, `categoria` TEXT NOT NULL, `descricao` TEXT NOT NULL, " +
                "`ocorridoEmMillis` INTEGER NOT NULL, `registradoEmMillis` INTEGER NOT NULL, `autorId` TEXT, `autorNome` TEXT, `situacao` TEXT NOT NULL, " +
                "`lotesJson` TEXT NOT NULL DEFAULT '[]', `notasJson` TEXT NOT NULL DEFAULT '[]', `conclusao` TEXT, `acaoCorretiva` TEXT, `acaoPrazoIso` TEXT, " +
                "`encerradaPorNome` TEXT, `encerradaEmMillis` INTEGER, `pendente` INTEGER NOT NULL DEFAULT 0, `versaoNoServidor` INTEGER, PRIMARY KEY(`id`))",
            "CREATE INDEX IF NOT EXISTS `index_ocorrencia_unidadeId` ON `ocorrencia` (`unidadeId`)"
        )
        /**
         * Plano de ação em 5W2H (G17): quatro colunas opcionais na não
         * conformidade, sem tocar no que já existe. `MigracaoDo5W2HTest` confere
         * com o esquema que o Room gera (schemas/…/17.json).
         */
        /** Impressão direta (etapa 2): motivo da reimpressão e tamanho da etiqueta em cada item da fila. */
        val SQL_17_18 = listOf(
            "ALTER TABLE item_de_impressao ADD COLUMN motivo TEXT",
            "ALTER TABLE item_de_impressao ADD COLUMN formato TEXT"
        )
        val MIGRACAO_17_18 = object : Migration(17, 18) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SQL_17_18.forEach(db::execSQL)
            }
        }
        val SQL_16_17 = listOf(
            "ALTER TABLE nao_conformidade ADD COLUMN porQue TEXT",
            "ALTER TABLE nao_conformidade ADD COLUMN onde TEXT",
            "ALTER TABLE nao_conformidade ADD COLUMN como TEXT",
            "ALTER TABLE nao_conformidade ADD COLUMN custoEstimadoCentavos INTEGER"
        )
        val MIGRACAO_16_17 = object : Migration(16, 17) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SQL_16_17.forEach(db::execSQL)
            }
        }
        val MIGRACAO_15_16 = object : Migration(15, 16) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SQL_15_16.forEach(db::execSQL)
            }
        }
        val MIGRACAO_14_15 = object : Migration(14, 15) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE roteiro ADD COLUMN situacao TEXT NOT NULL DEFAULT 'publicado'")
                db.execSQL("ALTER TABLE roteiro ADD COLUMN substituiVersao TEXT")
                db.execSQL("ALTER TABLE roteiro ADD COLUMN origemId TEXT")
                db.execSQL("ALTER TABLE roteiro ADD COLUMN doSistema INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE roteiro ADD COLUMN pendente INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE roteiro ADD COLUMN versaoNoServidor INTEGER")
                db.execSQL("UPDATE roteiro SET doSistema = 1 WHERE id = 'roteiro-rdc216'")
                db.execSQL("ALTER TABLE visita ADD COLUMN roteiroVersao INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE visita ADD COLUMN itensExtrasJson TEXT NOT NULL DEFAULT '[]'")
                db.execSQL("ALTER TABLE resposta_de_visita ADD COLUMN valor TEXT")
                db.execSQL("ALTER TABLE insumo ADD COLUMN arquivado INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE ficha_tecnica ADD COLUMN arquivado INTEGER NOT NULL DEFAULT 0")
            }
        }
        val MIGRACAO_13_14 = object : Migration(13, 14) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE unidade ADD COLUMN timeZone TEXT NOT NULL DEFAULT 'America/Sao_Paulo'")
                db.execSQL("ALTER TABLE lote ADD COLUMN reservaId TEXT")
                db.execSQL("ALTER TABLE lote ADD COLUMN timeZone TEXT")
                db.execSQL("ALTER TABLE faixa_de_sequencial ADD COLUMN reservaId TEXT")
                db.execSQL("ALTER TABLE faixa_de_sequencial ADD COLUMN requestId TEXT")
                db.execSQL("ALTER TABLE faixa_de_sequencial ADD COLUMN deviceId TEXT")
                db.execSQL("ALTER TABLE faixa_de_sequencial ADD COLUMN timeZone TEXT")
            }
        }
        val MIGRACAO_12_13 = object : Migration(12, 13) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE anexo ADD COLUMN unidadeId TEXT")
                db.execSQL("ALTER TABLE anexo ADD COLUMN visitaId TEXT")
                db.execSQL("ALTER TABLE anexo ADD COLUMN sha256 TEXT")
            }
        }
        private const val BANCO_DEMONSTRACAO = "demo"
        private const val NOME_DEMONSTRACAO = "saniflow.db"
        private val instancias = ConcurrentHashMap<String, BancoLocal>()

        val MIGRACAO_11_12 = object : Migration(11, 12) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS versao_de_registro (entidade TEXT NOT NULL, registroId TEXT NOT NULL, versao INTEGER NOT NULL, PRIMARY KEY(entidade, registroId))")
            }
        }

        private val MIGRACAO_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN acaoCorretiva TEXT")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN situacaoAcao TEXT")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN execucaoDescricao TEXT")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN execucaoEm INTEGER")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN resultadoEficacia TEXT")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN verificacaoDescricao TEXT")
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN verificacaoEm INTEGER")
            }
        }

        private val MIGRACAO_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE nao_conformidade ADD COLUMN versaoNoServidor INTEGER")
            }
        }

        private val MIGRACAO_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE insumo ADD COLUMN pendente INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE insumo ADD COLUMN versaoNoServidor INTEGER")
            }
        }

        private val MIGRACAO_10_11 = object : Migration(10, 11) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS relatorio_arquivado (visitaId TEXT NOT NULL PRIMARY KEY, unidadeId TEXT NOT NULL, profissionalId TEXT NOT NULL, caminho TEXT NOT NULL, sha256 TEXT NOT NULL)")
            }
        }

        private val MIGRACAO_9_10 = object : Migration(9, 10) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE profissional ADD COLUMN modulosPorUnidade TEXT NOT NULL DEFAULT '{}'")
            }
        }

        private val MIGRACAO_8_9 = object : Migration(8, 9) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE medicao ADD COLUMN acaoAutorId TEXT")
                db.execSQL("ALTER TABLE medicao ADD COLUMN acaoAutorNome TEXT")
                db.execSQL("ALTER TABLE medicao ADD COLUMN acaoAutorRegistro TEXT")
            }
        }

        private val MIGRACAO_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE lote ADD COLUMN baixaAutorId TEXT")
                db.execSQL("ALTER TABLE lote ADD COLUMN baixaAutorNome TEXT")
                db.execSQL("ALTER TABLE lote ADD COLUMN baixaAutorRegistro TEXT")
            }
        }

        private val MIGRACAO_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE documento ADD COLUMN arquivoCaminho TEXT")
            }
        }

        private val MIGRACAO_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE compromisso ADD COLUMN pendente INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE compromisso ADD COLUMN versaoNoServidor INTEGER")
            }
        }

        private val MIGRACAO_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE ficha_tecnica ADD COLUMN produtoId TEXT")
                db.execSQL("ALTER TABLE ficha_tecnica ADD COLUMN versaoNoServidor INTEGER")
            }
        }

        /** Mantém o arquivo legado só para a demonstração e cria um arquivo por conta real. */
        fun obter(contexto: Context, escopo: String = BANCO_DEMONSTRACAO): BancoLocal {
            val app = contexto.applicationContext
            val chave = nomeDoBanco(escopo)
            return instancias.computeIfAbsent(chave) { construir(app, chave) }
        }

        private fun nomeDoBanco(escopo: String): String {
            if (escopo == BANCO_DEMONSTRACAO) return NOME_DEMONSTRACAO
            val idSeguro = escopo.filter { it.isLetterOrDigit() || it == '-' || it == '_' }
            require(idSeguro.isNotBlank() && idSeguro == escopo) { "Escopo de banco inválido." }
            return "saniflow_conta_$idSeguro.db"
        }

        private fun construir(contexto: Context, nome: String): BancoLocal =
            Room.databaseBuilder(contexto, BancoLocal::class.java, nome)
                .addMigrations(MIGRACAO_1_2, MIGRACAO_2_3, MIGRACAO_3_4, MIGRACAO_4_5, MIGRACAO_5_6, MIGRACAO_6_7, MIGRACAO_7_8, MIGRACAO_8_9, MIGRACAO_9_10, MIGRACAO_10_11, MIGRACAO_11_12, MIGRACAO_12_13, MIGRACAO_13_14, MIGRACAO_14_15, MIGRACAO_15_16, MIGRACAO_16_17, MIGRACAO_17_18)
                .addCallback(object : Callback() {
                    override fun onOpen(db: SupportSQLiteDatabase) {
                        // Chave estrangeira ligada: a fila de saída envia pai antes
                        // de filho e o banco local precisa cobrar a mesma ordem.
                        db.execSQL("PRAGMA foreign_keys = ON")
                    }
                })
                .build()

        /** Banco em memória, para teste instrumentado. */
        fun emMemoria(contexto: Context): BancoLocal =
            Room.inMemoryDatabaseBuilder(contexto, BancoLocal::class.java)
                .allowMainThreadQueries()
                .build()
    }
}
