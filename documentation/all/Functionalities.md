# Restaurant Management System — Functionalities

**Versão:** 0.4 · Requisitos propostos · [Visão do produto](Product.md)

Legenda: **MVP** = primeira versão operacional; **Evolução** = posterior; **Futuro** = fora do escopo inicial. Os requisitos abaixo definem comportamento, não telas finais.

## 1. Autenticação e controle de acesso — fase posterior

Implementar funcionalidades primeiro em ambiente local/staging privado. Desde a fundação, toda ação recebe um contexto de ator e passa por uma interface de política de autorização; não confiar em role enviado pelo cliente. Um adaptador de desenvolvimento com ator fixo só pode existir em ambiente explicitamente não produtivo. Piloto remoto sem Better Auth exige perímetro privado (por exemplo Cloudflare Access) protegendo manager e API administrativa; caso contrário, não publicar. A fase de acesso é condição para liberação pública administrativa.

Better Auth para e-mail/senha, cadastro público desabilitado, Owner inicial provisionado de forma segura. Sessão opaca de 7 dias a partir do login (proposta: sem extensão automática no MVP); cada novo login cria token novo, sessões de outros dispositivos permanecem válidas salvo revogação explícita. Logout revoga a sessão atual no servidor; desativação de usuário e recuperação revogam todas. Cookies seguros HttpOnly, Secure; não armazenar tokens no localStorage. MFA e envio automático de e-mail adiados. Recuperação manual: identidade verificada fora do sistema, mecanismo de redefinição de uso único ou credencial temporária com troca obrigatória, expiração curta, auditoria e revogação; nunca recuperar a senha antiga. Procedimento protegido para recuperar último Owner. Não criar fluxo inseguro temporário.

### 1.1. Roles e permissões (alvo)

![Hierarquia de acesso](assets/access-control.svg)

Owner: tudo, inclusive flags, administradores e permissões. Admin: operação completa, gerencia somente Users, sem controles exclusivos do Owner. User: direitos básicos de pedidos ativos e permissões adicionais concedidas pelo Owner. A matriz é proposta, exceto as restrições de pedidos finalizados, reabertura e cadastro retroativo, confirmadas pelo proprietário.

| Permission key | Owner | Admin | User padrão | Concessão a User |
|---|:---:|:---:|:---:|:---:|
| `features.manage`, `access.manage`, `admins.manage` | ✓ | — | — | Não |
| `users.manage` | ✓ | ✓ | — | Não |
| `restaurant.manage`, `hours.manage` | ✓ | ✓ | — | Sim |
| `catalog.read` | ✓ | ✓ | ✓ | Sim |
| `catalog.manage`, `catalog.availability` | ✓ | ✓ | — | Sim |
| `orders.read`, `orders.create`, `orders.update`, `orders.transition` | ✓ | ✓ | ✓ | Sim |
| `orders.editCompleted`, `orders.reopen`, `orders.backdate` | ✓ | ✓ | — | **Não** |
| `orders.cancel`, `orders.discount` | ✓ | ✓ | — | Sim (proposta) |
| `customers.read`, `customers.manage` | ✓ | ✓ | — | Sim |
| `payments.read`, `payments.record` | ✓ | ✓ | — | Sim |
| `finance.read`, `audit.read`, `reports.export` | ✓ | ✓ | — | Sim (exportação futura) |

Permissões aditivas a User, sem deny individual nem papéis personalizados agora. Leitura é pré-requisito para mutações. `orders.read` inclui dados necessários ao atendimento, mas não diretório completo de clientes nem detalhes financeiros protegidos. Edição operacional não concede autorização para confirmar pagamentos ou editar descontos; essas ações continuam separadas. Nunca permitir escalada de papéis, alteração de admins pelo Admin ou remoção do último Owner. Mudanças de acesso refletem na próxima requisição; autorização sempre no servidor.

### 1.2. Feature Flags (Owner) — fase posterior

Somente Owner altera flags; desabilitar módulo não apaga dados. Até existir painel de flags, defaults internos não editáveis e configuração operacional simples. Flags não substituem permissões.

| Flag | Default proposto | Efeito |
|---|---|---|
| `storefrontOrdering` | true | Link/carrinho quando o site adotar o contrato |
| `delivery`, `pickup` | true | Modalidades de novos pedidos |
| `dineIn` | false | Consumo local |
| `scheduledOrders` | true | Novos agendamentos |
| `financeReports` | true | Relatórios financeiros |
| `directWebOrders` | false | Só habilitar após implementação futura |

`acceptsOrders` pausa recebimento, não impede concluir pedidos existentes. Não desabilitar login, auditoria ou funções essenciais. Não impedir acesso do Owner à configuração de flags.

## 2. Painel administrativo e dashboard (MVP)

![Conceito visual do painel](assets/dashboard.svg)

Visão inicial: pedidos ativos, pedidos recebidos hoje, vendas finalizadas e valores recebidos (indicadores financeiros apenas com `finance.read` e flag). Navegação de acordo com permissões: Dashboard, Pedidos, Productos, Categorías, Clientes, Finanzas, Horarios, Usuarios, Configuración. Preferência inicial de espanhol no Orient Food; responsivo, suporte a teclado, foco visível, contraste e mensagens de erro compreensíveis.

## 3. Produtos e categorias (MVP)

FR-CAT-01: listar, buscar, ordenar, criar, editar, arquivar categorias; não excluir categoria com produtos ativos sem reatribuir ou remover a associação. Categoria configurável, não enum.

FR-PROD-01: CRUD (novo produto começa indisponível até publicação explícita) com nome, subtítulo opcional, descrição opcional, imagem, preço, unidades por porção opcionais, categoria opcional, ordenação, disponibilidade e timestamps. Soft delete para preservar históricos.

FR-PROD-02: disponibilizar/indisponibilizar rapidamente, inclusive sem alterar demais campos; menu público distingue indisponível de arquivado. Produto indisponível aparece como indisponível (sem botão de pedido); produto arquivado não aparece. Preço e disponibilidade são validados no backend em criação/edição de pedido.

FR-PROD-03: cada opção vendida é um produto independente. Harumaki 2u/4u/6u são três registros, sem variantId, sem produto pai. Combos são produtos comuns com nome/descrição e preço próprios. Não haverá estoque automático nem decomposição de combos no MVP.

FR-PROD-04: upload de JPEG/PNG/WebP validado pelo servidor (limite inicial proposto 5 MiB), chave gerada pelo backend, bucket R2 por instância. Não remover arquivo ainda referenciado. Preview e substituição sem perder referência anterior até salvar. URLs públicas de imagem geradas pelo backend.

![Exemplo de cadastro de produtos independentes](assets/products.svg)

## 4. Horários e operação (MVP)

![Conceito de edição dos horários](assets/hours.svg)

- Definir zero ou múltiplos intervalos por dia da semana; ISO 8601: 1=segunda, 7=domingo. Sem intervalos = fechado. Suportar intervalo após meia-noite via `closesNextDay`. Rejeitar sobreposições, inclusive entre dias adjacentes.
- Exceções por data local (feriados, folgas, abertura especial), que substituem a programação daquela data, inclusive trechos de madrugada originados no dia anterior. Exceções com horários também podem atravessar a meia-noite; uma exceção explícita na data seguinte prevalece.
- Configurar pausa de novos pedidos, retirada, delivery, consumo local e agendamento; taxa de entrega padrão com ajuste por pedido proposto (zonas/distância em evolução), mínimo do pedido e tempo estimado de preparo.
- Separar horário de funcionamento de disponibilidade de agendamento. O site pode apresentar informações e montar pedido fora do horário; pedido imediato só é aceito dentro da janela autorizada. No fluxo inicial via WhatsApp, a confirmação é sempre humana. Pedido agendado exige data futura e horário permitido. Slots específicos com capacidade (como eventos de Natal) ficam para evolução; no MVP o funcionário pode confirmar agendamentos manualmente dentro das janelas configuradas, sem capacidade automática.

## 5. Perfil operacional e site público

Manager administra nome, contatos, endereço, fuso, idioma, moeda inicial e regras operacionais do restaurante. Logo, capa institucional, cores, layout, textos, redes sociais e SEO são definidos no código/assets do site de cada cliente, não no manager. Sem WebsiteSettings, editor visual ou template obrigatório. Imagem de produto continua dinâmica no R2. Moeda imutável depois do primeiro pedido sem migração explícita.

![Sites sob medida](assets/storefront.svg)

Integração do site está adiada. Contrato público permitirá consultar catálogo, disponibilidade, horários e dados operacionais. O site atual permanece independente; seu link WhatsApp existente não cria pedido automaticamente. O contrato não impõe layout, checkout ou stack a outros sites.

## 6. Pedidos — operação inicial

FR-ORD-01: criação manual diretamente em RECEIVED. Produtos ativos, quantidades positivas, nome do cliente, modalidade, origem, notas e agendamento opcional. Backend calcula valores; valida novas linhas, disponibilidade, regras operacionais e mínimo. Sem preço arbitrário ou estoque automático. Desconto e taxa variável por pedido são propostas; desconto exige permissão própria. Pedidos anteriores: somente Admin/Owner podem fornecer `orderedAt` de dia local anterior, com motivo. `createdAt` permanece instante real de registro. Horário/pausa/disponibilidade atuais não devem invalidar um pedido histórico já aceito; registrar exceção auditada, usar preços atuais por padrão e não inventar preços históricos. Correções de preço histórico explícitas ficam para especificação posterior.

FR-ORD-02: todos os papéis podem editar pedidos ativos em qualquer etapa (inclusive PREPARING, READY e OUT_FOR_DELIVERY). COMPLETED só Admin/Owner, sem necessidade de reabrir para corrigir dados. CANCELLED permanece terminal (proposta). Dados históricos: conservar snapshot de nome/preço das linhas existentes; novas linhas usam catálogo atual e precisam estar disponíveis. Mudança de quantidade em linha existente preserva preço e não exige disponibilidade atual; mudança de modalidade/endereço deve manter consistência. Se pedido pago mudar de total, manter o valor recebido e sinalizar divergência financeira, sem apagar pagamento ou exigir permissão financeira para editar itens (ver seção 8). Status, número, pagamento e timestamps de sistema não são alterados por PATCH genérico. Histórico de alterações e motivo obrigatório em edição de COMPLETED. Não deletar pedidos.

FR-ORD-03: Kanban: Recibidos, En preparación, Listos, En delivery, Finalizados. Cancelados em filtro próprio. Arrastar ou botões acessíveis. Validação de transições no servidor.

![Estados e reabertura](assets/order-status.svg)

| Estado atual | Destinos permitidos |
|---|---|
| RECEIVED | PREPARING, CANCELLED |
| PREPARING | READY, CANCELLED |
| READY | OUT_FOR_DELIVERY (DELIVERY), COMPLETED (PICKUP/DINE_IN), CANCELLED |
| OUT_FOR_DELIVERY | COMPLETED, CANCELLED |
| COMPLETED | RECEIVED (reabertura explícita, somente Admin/Owner, com motivo) |
| CANCELLED | Nenhum |

Reabertura proposta retorna para RECEIVED, mantém itens/pagamento e limpa `completedAt` atual; histórico preserva conclusão anterior e nova conclusão tem nova data. Reabertura não é cancelamento nem estorno. Cancelar exige permissão e motivo; pago cancelado fica sinalizado para revisão financeira. Sem retrocesso comum entre estados. Se modalidade mudar de DELIVERY para PICKUP durante OUT_FOR_DELIVERY, operação explícita auditada deve retornar ao estado READY (proposta; não deixar combinação inválida). Conclusão pode ocorrer sem pagamento.

FR-ORD-04: filtros por data local de pedido (`orderedAt`), registro (`createdAt`), agendamento, conclusão, estado, modalidade e busca. Polling inicialmente; optimistic locking via `version`, número único por instância, idempotência e histórico de mutações críticas.

## 7. Clientes (MVP)

Cadastro e busca de clientes com nome e telefone normalizado (E.164 quando possível), e-mail opcional, histórico e observações. Pedido pode existir sem cadastro persistente; snapshot de nome/telefone/endereço preserva histórico. Não exigir conta do visitante. Evitar duplicatas por telefone e permitir correções com auditoria. Exclusão/anonimização de dados pessoais exige fluxo de retenção específico, a definir conforme obrigações aplicáveis.

## 8. Pagamentos e finanças — operação inicial

Registro manual no próprio pedido, sem entidade Payment, múltiplos meios, processamento de cartão ou pagamentos parciais. Campos principais: `paymentMethod` (CASH, BANK_TRANSFER, CREDIT_CARD, DEBIT_CARD, OTHER; nulo até informado) e `paymentStatus` (PENDING, OVERDUE, PAID). Auxiliares: `paymentDueAt` e `paidAt`; proposta adicional `paidAmount` para preservar dinheiro efetivamente recebido quando o total do pedido muda. Prazo nulo não gera atraso; política de prazo padrão ainda a definir. Status calculado no backend, não editável diretamente; PAID quando recebimento cobre o total (excesso exige revisão), OVERDUE quando não integral e prazo passou, PENDING caso contrário. Total zero pode ser PAID sem recebimento. Métodos aceitos configuráveis. Não guardar dados de cartão.

Confirmação de pagamento registra método, valor integral atual e data efetiva; operação idempotente e auditada. Após alteração de pedido pago, manter paidAmount/paidAt e sinalizar `paymentReviewRequired` quando valor recebido difere do total, ou quando cancelado com recebimento. Isso não implementa pagamentos parciais: é uma exceção operacional a resolver manualmente; não sobrescrever o recebimento anterior com uma segunda confirmação. Owner/Admin registram correção/reconciliação manual com motivo e valor efetivamente retido, após verificar pagamento adicional/devolução fora do sistema. Não há estorno automático, livro-caixa de transações nem relatórios de estornos detalhados no MVP. Reconciliação auditada pode alterar o snapshot financeiro; histórico preserva valores anteriores. Esta política é proposta para validação.

![Relatório financeiro](assets/finance.svg)

Relatório simples: vendas finalizadas por completedAt, recebimentos registrados por paidAt e paidAmount, pedidos por orderedAt, saldo pendente e atrasado atuais de pedidos não cancelados, ticket médio e distribuição por método. Divergências e cancelados pagos em revisão separada. Valores históricos refletem correções ao snapshot atual; não oferecer saldo histórico na data de corte nem livro-caixa líquido sem modelar eventos financeiros completos. Reabertura retira pedido de vendas finalizadas até nova conclusão; histórico mantém eventos anteriores. Não confundir vendas e dinheiro recebido. Exportação, despesas e lucro são evolução.

## 9. Auditoria e administração (MVP)

Registrar ações críticas desde a operação inicial: produtos, disponibilidade, horários, pedidos, pagamentos e correções; papéis/permissões/flags quando entregues. Guardar ator, ação, objeto, horário, contexto mínimo e motivo se necessário. Não guardar senhas, tokens ou conversas em logs de auditoria. Consulta administrativa com `audit.read` quando controle de acesso for entregue. O operador da plataforma usa ferramentas de infraestrutura separadas, não conta Owner global.

## 10. Evolução e integrações adiadas

Pedido direto do site: validação integral no backend, idempotência, proteção contra spam, pedido inicialmente PENDING_CONFIRMATION, confirmação humana; nenhum pagamento online na primeira evolução. API de status público não expõe pedidos por IDs enumeráveis; eventual token de consulta será projetado separadamente.

WhatsApp + IA: não implementar Meta API, webhooks, filas, conversas, modelos de IA, credenciais, flags ou automação no MVP. Preservar a origem WHATSAPP para pedidos manuais e interfaces de casos de uso internas para futura integração. Futura IA deverá consultar menu/horário, criar rascunho e solicitar aprovação, sem decidir valores ou disponibilidade por conta própria. Avaliar políticas Meta, elegibilidade, consentimento, custos, deduplicação e transferência para humano em especificação posterior. Não se garante integração sem mudanças: prevê-se adicionar adaptadores, entidades e endpoints, mantendo as regras centrais.

[Product](Product.md) · [Models](Models.md) · [API](API.md) · [Architecture](Architecture.md)
