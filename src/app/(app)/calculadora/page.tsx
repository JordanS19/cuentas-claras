import { NetCalculator } from "@/components/net-calculator";
import { fiscalPeriods } from "@/server/fiscal";
import { getFormOptions } from "@/server/session";
export const metadata = { title: "Calculadora de neto" };
export default async function Page() {
  const options = await getFormOptions();
  return <><div className="head page"><h1>Calculadora de neto</h1></div><NetCalculator periods={await fiscalPeriods()} options={options} /></>;
}
