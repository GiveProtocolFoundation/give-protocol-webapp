import { jest, describe, it, expect } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { PaymentMethodToggle } from "./PaymentMethodToggle";

describe("PaymentMethodToggle", () => {
  it("switches to wallet when wallet gifts are available", () => {
    const onChange = jest.fn();
    render(<PaymentMethodToggle value="card" onChange={onChange} />);
    fireEvent.click(screen.getByText("Wallet"));
    expect(onChange).toHaveBeenCalledWith("crypto");
  });

  it("disables the wallet option when cryptoDisabled is set", () => {
    const onChange = jest.fn();
    render(
      <PaymentMethodToggle value="card" onChange={onChange} cryptoDisabled />,
    );
    const walletButton = screen.getByText("Wallet").closest("button");
    expect(walletButton).toBeDisabled();
    fireEvent.click(screen.getByText("Wallet"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the card option usable when wallet gifts are off", () => {
    const onChange = jest.fn();
    render(
      <PaymentMethodToggle value="crypto" onChange={onChange} cryptoDisabled />,
    );
    fireEvent.click(screen.getByText("Card"));
    expect(onChange).toHaveBeenCalledWith("card");
  });

  it("invokes onCryptoUnavailableClick instead of onChange when cryptoDisabled and handler is provided", () => {
    const onChange = jest.fn();
    const onCryptoUnavailableClick = jest.fn();
    render(
      <PaymentMethodToggle
        value="card"
        onChange={onChange}
        cryptoDisabled
        onCryptoUnavailableClick={onCryptoUnavailableClick}
      />,
    );
    const walletButton = screen.getByText("Wallet").closest("button");
    expect(walletButton).not.toBeDisabled();
    expect(walletButton).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByText("Wallet"));
    expect(onCryptoUnavailableClick).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });
});
