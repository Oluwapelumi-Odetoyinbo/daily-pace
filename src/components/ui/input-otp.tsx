import { OTPInput, OTPInputContext } from 'input-otp'
import { Minus } from 'lucide-react'
import { type ComponentProps, useContext } from 'react'

// shadcn/ui Input OTP composition with Daily Pace styles.
export function InputOTP(props: ComponentProps<typeof OTPInput>) {
  return <OTPInput {...props} containerClassName="auth-code" />
}

export function InputOTPGroup({ children }: ComponentProps<'div'>) {
  return <div className="auth-code-group" aria-hidden="true">{children}</div>
}

export function InputOTPSlot({ index }: { index: number }) {
  const { slots } = useContext(OTPInputContext)
  const slot = slots[index]

  return (
    <span
      className="auth-code-slot"
      data-active={slot?.isActive || undefined}
      data-caret={slot?.hasFakeCaret || undefined}
    >
      {slot?.char}
    </span>
  )
}

export function InputOTPSeparator() {
  return <span className="auth-code-separator" aria-hidden="true"><Minus size={16} /></span>
}
