import { getBrand } from "@/lib/config";
import { CartPage } from "@/components/store/CartPage";

export const metadata = { title: "Cart" };

export default function Cart() {
  const b = getBrand();
  const paymentNote = b.features.onlinePayments
    ? "You will be redirected to pay the advance securely."
    : `We will call you to confirm measurements. Pay the advance by UPI, bank transfer or at our store. Questions? Call ${b.phone}.`;
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Your cart</h1>
      <CartPage fmt={{ numberLocale: b.numberLocale, currencySymbol: b.currencySymbol }} paymentNote={paymentNote} />
    </>
  );
}
