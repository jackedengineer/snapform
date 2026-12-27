/* The space under a page's last line, kept for a page that really scrolls.
   As a fixed margin it made a page that fits scroll for a few pixels. The
   frame's stylesheet uses --end as that margin. */
type Shell = {
  style: {
    setProperty(name: string, value: string): unknown;
    removeProperty(name: string): unknown;
  };
};
type Main = { getBoundingClientRect(): { bottom: number } };
type View = { innerHeight: number; scrollY: number };

export function markPageEnd(shell: Shell, main: Main, view: View) {
  const end = Math.floor(main.getBoundingClientRect().bottom + view.scrollY);
  if (end > view.innerHeight) shell.style.setProperty('--end', '64px');
  else shell.style.removeProperty('--end');
}
