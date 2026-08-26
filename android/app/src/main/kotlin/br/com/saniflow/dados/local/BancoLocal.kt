package br.com.saniflow.dados.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.sqlite.db.SupportSQLiteDatabase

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
        FaixaDeSequencialEntidade::class
    ],
    version = 1,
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

    companion object {
        private const val NOME = "saniflow.db"

        @Volatile
        private var instancia: BancoLocal? = null

        fun obter(contexto: Context): BancoLocal =
            instancia ?: synchronized(this) {
                instancia ?: construir(contexto.applicationContext).also { instancia = it }
            }

        private fun construir(contexto: Context): BancoLocal =
            Room.databaseBuilder(contexto, BancoLocal::class.java, NOME)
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
