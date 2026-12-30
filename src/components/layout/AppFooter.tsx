export function AppFooter() {
  return (
    <footer className="mt-auto w-full border-t border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[color:var(--sll-text-muted)]">
      <div className="flex flex-wrap items-center gap-3">
        <span>&copy; {new Date().getFullYear()} SLL Hub. Todos os direitos reservados.</span>
        <span aria-hidden="true">·</span>
        <a
          href="/termos"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[color:var(--sll-text-muted)] underline-offset-2 hover:text-[color:var(--sll-b-brand)] hover:underline"
        >
          Termos de Serviço
        </a>
        <span aria-hidden="true">·</span>
        <a
          href="/privacidade"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[color:var(--sll-text-muted)] underline-offset-2 hover:text-[color:var(--sll-b-brand)] hover:underline"
        >
          Privacidade
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span>DESENVOLVIDO POR:</span>
        <span className="font-bold text-[color:var(--sll-text)]">RAV Marketing e Treinamento LTDA</span>
        <span>· CNPJ 62.894.336/0001-00</span>
      </div>
    </footer>
  );
}

export default AppFooter;
