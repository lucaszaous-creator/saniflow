// Link de recuperação pedido pelo app. No celular com o Bopra, o App Link abre o
// app antes desta página; aqui (computador ou celular sem o app) o fragmento com
// o token segue para o portal, que nunca o envia ao servidor nesta passagem.
location.replace('../portal/' + location.hash);
