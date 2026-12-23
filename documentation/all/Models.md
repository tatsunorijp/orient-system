# Restaurant Management System — Models

**Versão:** 0.4 · Modelo lógico proposto · [Functionalities](Functionalities.md) · [API](API.md)

## 1. Convenções

Uma instância, um banco, um restaurante físico. Não há `Tenant`, `tenantId`, `ProductVariant`, `variantId`, produto pai, nem entidades WhatsApp/IA. `Restaurant` e configurações são singletons com chave fixa `1`; os demais IDs são UUIDs gerados no servidor. `?` indica nullable. Datas de evento são RFC 3339 em UTC (`2026-12-22T15:00:00Z`); datas de calendário `YYYY-MM-DD` e horários `HH:mm` são locais ao restaurante, cujo fuso IANA é armazenado. Dias ISO 8601 (1–7). D1 é SQLite: `TEXT` para UUID, data e enum; `INTEGER` para bool (0/1), dinheiro e versão; `REAL` para coordenadas. Usar checks, FKs, índices e validação na fronteira. Dinheiro é inteiro não negativo em unidades mínimas ISO 4217 (PYG sem centavos). Validar safe integer no JS e limites de negócio; não usar ponto flutuante para cálculo monetário. Nomes de propriedades em camelCase na API e snake_case no SQL. Todos os campos de servidor são read-only no contrato de escrita, salvo indicação explícita.

![Diagrama de relacionamento](assets/erd.svg)

## 2. Tipos e enums

```ts
type UserRole = 'OWNER' | 'ADMIN' | 'USER';
type OrderStatus = 'RECEIVED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
type FulfillmentType = 'PICKUP' | 'DELIVERY' | 'DINE_IN';
type OrderSource = 'MANUAL' | 'WEB' | 'WHATSAPP' | 'PHONE' | 'IN_PERSON';
type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'OTHER';
type PaymentStatus = 'PENDING' | 'OVERDUE' | 'PAID';
type ActorType = 'USER' | 'SYSTEM';
type TimeInterval = { opensAt: string; closesAt: string; closesNextDay: boolean };
type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
```

Enums serializados como strings (exceto Weekday). O frontend pode mapear Weekday para labels localizadas. Não incluir AI como ator até implementação.

## 3. Restaurant (restaurant)

| Campo | Tipo | Regra |
|---|---|---|
| id | 1 | Singleton |
| name | string | Obrigatório |
| phoneNumber, email, address | string? | Contato público |
| latitude, longitude | number? | Par válido ou ambos nulos |
| timezone | string | IANA; ex. America/Asuncion |
| currency | string | ISO 4217; ex. PYG |
| locale | string | BCP 47; ex. es-PY |
| createdAt, updatedAt | datetime | Gerados pelo servidor |

Moeda imutável após primeiro pedido. Validar longitude [-180,180] e latitude [-90,90].

## 4. RestaurantSettings (restaurant_settings)

| Campo | Tipo | Regra |
|---|---|---|
| id | 1 | Singleton |
| acceptsOrders | boolean | Pausa novos pedidos |
| minimumOrderAmount | integer? | Nulo = sem mínimo; aplicado ao subtotal menos desconto, sem entrega |
| defaultPreparationTimeMinutes | integer | Positivo |
| deliveryFee | integer | Taxa padrão de entrega |
| acceptedPaymentMethods | PaymentMethod[] | Não vazio; JSON validado |
| updatedAt | datetime | Servidor |

Modalidades e agendamento são definidos pelas flags, evitando duplicar fontes de verdade. Taxa zero para modalidades não DELIVERY; ajuste por pedido é proposta. Política de prazo de pagamento ainda a definir.

## 5. FeatureFlag (feature_flags) — fase de acesso

| Campo | Tipo | Regra |
|---|---|---|
| key | string | PK, conjunto fechado do código |
| enabled | boolean | Alterável apenas por Owner |
| updatedByUserId | UUID? | FK User (null para seed) |
| updatedAt | datetime | Servidor |

Keys/defaults em [Functionalities](Functionalities.md#12-feature-flags-owner). `directWebOrders` só habilitável quando implementado. Flags não substituem permissões nem regras do domínio. Seed idempotente sem sobrescrever valores existentes.

## 6. Site público (sem entidade de configuração visual)

Sem `WebsiteSettings` ou campos de identidade visual no banco. Layout, logo, capa institucional, textos e redes sociais pertencem ao repositório do site de cada cliente. Apenas perfil operacional, menu, imagens de produto e horários são disponibilizados por contratos públicos. Integração adiada.

## 7. User e UserPermission — fase de acesso

| User (`users`) | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| authSubject | string | Único; ID do sistema de autenticação |
| name | string | Obrigatório |
| email | string | Único, normalizado |
| role | UserRole | OWNER/ADMIN/USER |
| isActive | boolean | Desativação lógica |
| lastLoginAt | datetime? | Servidor |
| createdAt, updatedAt | datetime | Servidor |

Better Auth gerencia identidades, credenciais e sessões em tabelas próprias (user/account/session/verification conforme versão). `User` é perfil de autorização do domínio, vinculado por authSubject; evitar colisão de nomes físicos (ex.: `staff_users`). Confirmar schema/adapter D1 antes de migration. Não duplicar credenciais. Cada token tem expiração de 7 dias; login cria sessão independente, logout revoga sessão atual; desativação/reset revogam todas. Na fase operacional sem módulo de usuários, ator SYSTEM em ambiente privado, autoria humana nula ou referência de operador autenticado no perímetro; não simular USER autenticado em produção. Não retornar `authSubject` nos DTOs públicos de usuários. Nenhuma senha/token em texto claro. Não desativar o último Owner, inclusive sob concorrência. Não permitir que Admin altere Owner/Admin ou amplie acesso.

| UserPermission (`user_permissions`) | Tipo | Regra |
|---|---|---|
| userId | UUID | FK User |
| permissionKey | string | Conjunto permitido para USER |
| grantedByUserId | UUID | FK User, Owner autorizado |
| createdAt | datetime | Servidor |

PK composta (`userId`,`permissionKey`). Somente concessões adicionais a USER; a matriz de direitos de papel fica no código. Revogar concessões quando papel mudar. Não armazenar permissões efetivas duplicadas. Logs de concessão/revogação em AuditLog.

## 8. Category (categories)

| Campo | Tipo |
|---|---|
| id | UUID |
| name | string |
| description | string? |
| sortOrder | integer |
| createdAt, updatedAt | datetime |
| deletedAt | datetime? |

Ordenar por sortOrder e ID como desempate. Arquivar categoria apenas se nenhum produto ativo a referencia. Categorias arquivadas ficam fora do site. Unicidade de nome ativo por comparação normalizada é proposta.

## 9. Product (products)

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| categoryId | UUID? | FK Category ativa |
| name | string | Obrigatório |
| subtitle | string? | Ex.: 5 unidades |
| description | string? | Texto simples |
| imageKey | string? | FK MediaAsset |
| price | integer | >= 0, moeda do restaurante |
| unitsPerServing | integer? | > 0 ou null |
| isAvailable | boolean | Disponibilidade manual |
| sortOrder | integer | >= 0 |
| createdAt, updatedAt | datetime | Servidor |
| deletedAt | datetime? | Soft delete |

Sem `amount` genérico: preço = `price`, unidades por porção = `unitsPerServing`, quantidade solicitada = `OrderItem.quantity`. Estoque não é modelado no MVP. Nomes semelhantes são permitidos. Combo é produto independente. Não existe relacionamento entre opções de um mesmo prato.

![Produtos sem variantes](assets/products.svg)

```json
[
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb501","name":"Harumaki — 2 unidades","price":15000,"unitsPerServing":2,"isAvailable":true},
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb502","name":"Harumaki — 4 unidades","price":28000,"unitsPerServing":4,"isAvailable":true},
  {"id":"dc341a56-2e47-4f2c-b118-08bbd59bb503","name":"Harumaki — 6 unidades","price":40000,"unitsPerServing":6,"isAvailable":true}
]
```

Amostra parcial para ilustração, não DTO completo. `quantity: 2` do produto Harumaki 4u significa duas porções, totalizando oito unidades. O cliente paga duas vezes o preço cadastrado.

## 10. MediaAsset (media_assets)

| Campo | Tipo |
|---|---|
| key | string (PK) |
| contentType | string |
| sizeBytes | integer |
| createdByUserId | UUID? |
| createdAt | datetime |

Metadados no D1; bytes no R2. FKs de produto para key. Chaves aleatórias, sem caminho fornecido pelo cliente. Remover objeto somente após verificação de referências; compensar falhas parciais D1/R2 e limpar órfãos em tarefa segura. Não persistir URL pública como fonte de verdade.

## 11. BusinessHours e BusinessHourException

| BusinessHourInterval (`business_hour_intervals`) | Tipo |
|---|---|
| id | UUID |
| dayOfWeek | Weekday |
| opensAt, closesAt | HH:mm |
| closesNextDay | boolean |

Zero intervalos representa fechado. Horários iguais não são aceitos nesta versão; se fecha no mesmo dia, `closesAt > opensAt`; se cruza meia-noite, `closesAt < opensAt`. Validar sobreposições no conjunto semanal, incluindo virada domingo/segunda.

| BusinessHourException (`business_hour_exceptions`) | Tipo |
|---|---|
| id | UUID |
| date | LocalDate (único) |
| isClosed | boolean |
| reason | string? |
| createdAt, updatedAt | datetime |

| ExceptionInterval (`business_hour_exception_intervals`) | Tipo |
|---|---|
| id | UUID |
| exceptionId | UUID (FK) |
| opensAt, closesAt | HH:mm |
| closesNextDay | boolean |

Exceção fechada não tem intervalos; exceção aberta tem pelo menos um. Exceção substitui horário da data local, inclusive intervalo herdado da véspera. Se não houver exceção, o trecho noturno da data anterior entra na resolução. Validar possíveis sobreposições. Resposta de API agrupa intervalos em sete objetos; tabela relacional usa uma linha por intervalo. Atualização de conjunto é atômica. Slots/capacidade para agendamentos são evolução.

## 12. Customer (customers)

| Campo | Tipo |
|---|---|
| id | UUID |
| name | string |
| phoneNumber | string? |
| email | string? |
| notes | string? |
| createdAt, updatedAt | datetime |

Índice único parcial de telefone não nulo normalizado. Não excluir fisicamente registros com pedidos até política de anonimização. API não expõe dados de clientes para visitantes. Customer é opcional em Order.

## 13. Order (orders)

| Campo | Tipo | Regra |
|---|---|---|
| id | UUID | PK |
| orderNumber | string | Único e imutável por instância |
| customerId | UUID? | FK Customer |
| customerName | string | Snapshot obrigatório |
| customerPhone | string? | Snapshot |
| deliveryAddress | string? | Obrigatório para DELIVERY |
| status | OrderStatus | State machine |
| fulfillmentType | FulfillmentType | Modalidade |
| source | OrderSource | Origem declarada |
| subtotal | integer | Soma de itens |
| discount | integer | 0..subtotal |
| deliveryFee | integer | Zero para não DELIVERY |
| total | integer | subtotal - discount + deliveryFee |
| currency | string | Snapshot ISO 4217 |
| paymentMethod | PaymentMethod? | Nulo até informado |
| paymentDueAt | datetime? | Prazo; nulo não atrasa |
| paidAt | datetime? | Data de recebimento registrado |
| paidAmount | integer | Default 0; snapshot de recebimento real, proposta para edição de pedido pago |
| notes | string? | Observações |
| orderedAt | datetime | Data de negócio; dia anterior somente Admin/Owner + motivo |
| scheduledAt | datetime? | Agendamento |
| completedAt | datetime? | Última conclusão ativa; nulo após reabertura |
| cancelledAt | datetime? | Cancelamento |
| createdByUserId | UUID? | FK User quando existir; nulo para SYSTEM |
| version | integer | Começa em 1; incrementa em mutações |
| createdAt, updatedAt | datetime | Servidor; não retrodatáveis |

`items`, `paymentStatus` e `paymentReviewRequired` são projeções de API, não colunas duplicadas. Não há tabela Payment. Número gerado atomicamente; não usar MAX()+1 sem proteção. Criação diretamente RECEIVED. Pedido ativo editável em qualquer etapa; COMPLETED só Admin/Owner, inclusive reabertura para RECEIVED com motivo e limpeza de completedAt. CANCELLED terminal. `orderedAt` default agora, não pode ser futuro; datas anteriores respeitam fuso do restaurante. Agendamento retroativo pode representar evento já ocorrido; não alterar timestamps de auditoria. Datas de conclusão/pagamento históricas exigem fluxo próprio (não inferir a partir de orderedAt).

## 14. OrderItem (order_items)

| Campo | Tipo |
|---|---|
| id | UUID |
| orderId | UUID (FK Order) |
| productId | UUID (FK Product, soft-deleted permitido no histórico) |
| productName | string (snapshot) |
| quantity | integer > 0 (porções) |
| unitPrice | integer >= 0 (snapshot) |
| total | integer (quantity × unitPrice) |
| notes | string? |

Nome e preço preservados mesmo após edição/arquivamento de produto. Em qualquer edição permitida, quantidade de linha existente usa preço original; nova linha usa preço atual e produto ativo/disponível, salvo exceção histórica auditada. Totais calculados exclusivamente no backend. Mudanças em pedidos pagos não apagam o snapshot financeiro; divergências exigem revisão. Pedido finalizado só Admin/Owner pode editar.

## 14.1. OrderTotalHistory (order_total_history)

| Campo | Tipo |
|---|---|
| id | UUID |
| orderId | UUID (FK) |
| total | integer |
| orderVersion | integer |
| effectiveAt | datetime |
| changedByUserId | UUID? |

Append-only, snapshot inicial na criação e em cada alteração posterior do total; incluir no mesmo commit da alteração. Índice (order_id,effective_at,order_version). Preserva evolução dos valores para auditoria; não implica relatório histórico completo. Não substitui o histórico de status nem o log de auditoria.

## 15. OrderStatusHistory (order_status_history)

| Campo | Tipo |
|---|---|
| id | UUID |
| orderId | UUID (FK) |
| previousStatus | OrderStatus? (null na criação) |
| newStatus | OrderStatus |
| changedByUserId | UUID? (FK) |
| actorType | ActorType |
| reason | string? |
| createdAt | datetime |

Append-only; transição e histórico na mesma operação atômica. Motivo obrigatório para cancelamento, reabertura e correção de modalidade/estado.

## 16. Pagamento no Order (sem entidade separada)

`paymentMethod` e `paymentStatus` são os dois campos funcionais principais. `paymentDueAt`, `paidAt` e `paidAmount` permitem calcular situação e preservar o recebimento real. O snapshot financeiro deve obedecer: paidAmount >= 0; valor positivo exige método e paidAt; paidAt não futuro; total zero pode estar PAID sem recebimento.

Status derivado (relógio do servidor): recebimento superior ao total continua PAID, com revisão obrigatória de excedente.

```ts
function paymentStatus(order: Order, now: Date): PaymentStatus {
  if (order.paidAmount >= order.total && (order.paidAt !== null || order.total === 0)) return 'PAID';
  if (order.paymentDueAt && new Date(order.paymentDueAt) < now) return 'OVERDUE';
  return 'PENDING';
}
```

`paymentReviewRequired` = (paidAt != null e paidAmount != total) ou (status CANCELLED e paidAmount > 0). Cancelados excluídos do saldo a receber. Saldo pendente = max(total - paidAmount, 0), para não cancelados. Pagamento confirmado uma única vez; não substituir recebimento já registrado com nova confirmação. Ajustes manualmente reconciliados por Admin/Owner, com motivo e snapshot anterior/posterior no AuditLog; devoluções reais ocorrem fora do sistema. Se reconciliação zera valor recebido, limpar paidAt; se valor permanece positivo, registrar data efetiva informada (não futura). Não implementar transações parciais ou estornos automáticos. Relatórios por snapshot atual, não livro-caixa histórico; política sujeita a aprovação.

## 17. AuditLog (audit_logs)

| Campo | Tipo |
|---|---|
| id | UUID |
| actorType | ActorType |
| actorUserId | UUID? |
| action | string |
| resourceType | string |
| resourceId | string? |
| changes | JSON? (campos permitidos, redigidos) |
| reason | string? |
| requestId | string |
| createdAt | datetime |

Append-only, não registrar credenciais, tokens, dados de cartão ou PII desnecessária. Mutação crítica e auditoria atomicamente consistentes. Retenção a definir.

## 18. IdempotencyRecord e OrderCounter

| IdempotencyRecord (`idempotency_records`) | Tipo |
|---|---|
| scope | string (ação + ator/identidade do canal) |
| key | string (chave do cliente) |
| requestHash | string (payload canônico) |
| resourceId | string? |
| responseStatus | integer |
| responseBody | JSON (resposta mínima protegida) |
| createdAt, expiresAt | datetime |

PK (scope,key). Repetição com payload igual retorna resultado original; payload diferente = 409. TTL proposto 24h, com retenção maior para pagamentos se necessário. Revalidar autorização atual antes de replay. Nunca gravar resposta com secrets. Limpeza planejada. Registro de idempotência, escrita e histórico devem compartilhar garantia atômica.

`order_counters`: chave fixa (1), `next_number` inteiro positivo. Definir geração atômica com SQL e unicidade de `orderNumber`; lacunas são aceitáveis.

## 19. Relacionamentos e índices

- Category 1:N Product; Customer 0/1:N Order; Order 1:N OrderItem, OrderTotalHistory e OrderStatusHistory; Product 1:N OrderItem; User 1:N UserPermission e registros de autoria (fase de acesso); Exception 1:N ExceptionInterval; MediaAsset 1:N Product.
- Índices: produtos (category_id, deleted_at, sort_order), pedidos (status, ordered_at), (created_at), (scheduled_at), (completed_at), (paid_at), (payment_due_at), (customer_id, ordered_at), históricos (order_id, created_at/effective_at), audit (created_at, action), idempotency (expires_at). Indexar FKs.
- FKs restritivas para histórico; cascade apenas em filhos descartáveis de configurações. Validar constraints e migrations em D1 real. Testar atomicidade de edição versionada, reabertura, pagamento/reconciliação e idempotência; não presumir transações interativas.

## 20. DTOs e armazenamento

DTOs públicos são projeções do domínio, não serialização direta de tabelas. `ProductPublic` expõe imagem como `imageUrl`, não `imageKey`; não expõe dados arquivados. `OrderSummary` é projeção para Kanban; `OrderDetail` inclui itens e status financeiro derivado apenas conforme autorização; detalhes de pagamentos exigem permissão própria na fase de acesso. Contratos e exemplos em [API](API.md). Modelos futuros (WhatsApp, IA, estoque, filiais) não fazem parte do schema inicial.
