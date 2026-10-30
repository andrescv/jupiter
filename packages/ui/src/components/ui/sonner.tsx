import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useUi } from '../../stores/ui.ts';

const Toaster = ({ ...props }: ToasterProps) => {
  const dark = useUi((s) => s.dark);
  return (
    <Sonner
      theme={dark ? 'dark' : 'light'}
      className="toaster group"
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
