# Manager documents

These guides describe how to maintain the Manager. Start with the [package README](../README.md) for local setup and commands or the [Manager instructions](../AGENTS.md) for working rules.

| Question                                                        | Guide                                         |
| --------------------------------------------------------------- | --------------------------------------------- |
| Which module owns this code and what can it import?             | [Architecture](architecture.md)               |
| Why did we choose this approach? Which tools are still planned? | [Technical decisions](decisions.md)           |
| How should I name, type and structure React code?               | [Coding standards](coding-standards.md)       |
| Who owns a value, a draft or a server response?                 | [State management](state-management.md)       |
| How do I submit and recover a protected keyed write?            | [Blocking operations](blocking-operations.md) |
| How do I use or change tokens, themes and components?           | [Design system](design-system/README.md)      |
| Which tests cover the change and what does CI run?              | [Testing](testing.md)                         |

Organize guides by responsibility. Keep each rule in one place and link to it from related topics. Document accepted behavior alongside the implementation. Clearly identify decisions that still await integration.
