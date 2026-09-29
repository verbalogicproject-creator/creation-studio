// Sing an idea arrives in phase P3; until then this sheet says so.
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";

export function SingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Sing an idea" ctl="sing" title={<Tape size="m">Sing an idea</Tape>}>
      <div className="cs-sing">
        <p>Sing an idea arrives in phase P3. You will hum or sing a melody into the microphone and get notes you can edit. It will run on this device; nothing you sing leaves it without your say.</p>
        <Key ctl="sing.ok" label="OK" onClick={onClose} />
      </div>
    </Sheet>
  );
}
