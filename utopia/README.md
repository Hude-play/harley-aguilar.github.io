# UTOPIA · Fichas

Aplicativo independente para manter suas fichas pessoais no navegador, editar personagens, fazer rolagens, salvar anotações e baixar backups em JSON. Depois de carregar o aplicativo com conexão, o navegador pode usar o cache para reabrir as fichas offline. O livro de regras e a mesa abrem na [central do UTOPIA](https://utopia-neural.rogerlocomotivas.chatgpt.site/) para preservar sua conta e suas campanhas.

## Configuração do Cloudflare Pages

| Campo | Valor |
| --- | --- |
| Branch de produção | utopia-cloudflare |
| Diretório raiz | utopia |
| Framework | Nenhum |
| Comando de build | `node build.mjs` |
| Saída | `public` |
| Node.js | 22 ou posterior |

O build coleta apenas arquivos públicos da interface do UTOPIA, transforma a ficha em uma aplicação estática, verifica o JavaScript e gera os cabeçalhos e o cache. A versão compilada funciona sem banco de dados e sem solicitar uma conta. O comando aceita o diretório `sheet` do projeto original como argumento opcional para montar a aplicação sem depender da versão no ar.

Sirva `public` na raiz de um domínio HTTPS ou em localhost. A pasta gerada também pode ser enviada diretamente ao Cloudflare Pages. A publicação completa com sessões online e livro sincronizado permanece no ambiente original.

## Transferir personagens

Em Configurações, use **Exportar todas** no endereço antigo e **Importar ficha** no destino. Cada domínio guarda seus próprios personagens. A importação acrescenta cópias. Guarde o JSON fora do navegador.

Este projeto não inclui dados de personagens, rascunhos, imagens da mesa, chaves ou o servidor de autenticação.
