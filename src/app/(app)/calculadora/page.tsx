import { Title } from "@/components/bits";
import { NetCalculator } from "@/components/net-calculator";
import { fiscalPeriods } from "@/server/fiscal";
import { getFormOptions } from "@/server/session";
export const metadata = { title: "Calculadora de neto" };
export default async function Page() {
  const options = await getFormOptions();
  return <><Title title="Calculadora de neto">Escribe lo que ganas y ve a dónde se va cada peso.</Title><NetCalculator periods={await fiscalPeriods()} options={options} /></>;
}
