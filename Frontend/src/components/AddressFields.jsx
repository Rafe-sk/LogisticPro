import { Field } from './UI.jsx'
import ui from './UI.module.css'

export default function AddressFields({ kind, prefix, defaults = {}, value, onChange }) {
  const pickup = kind === 'pickup'
  const bind = (name) => value ? { value: value[name] ?? '', onChange }
    : { defaultValue: defaults[name] ?? (name === 'addressType' ? 'home' : '') }
  const id = (suffix) => `${prefix || kind}-${suffix}`
  const name = pickup ? 'senderName' : 'recipientName'
  return <div className={ui.fieldGrid}>
    <Field label={pickup ? 'Sender name' : 'Recipient name'} name={name} id={id(pickup ? 'sender-name' : 'recipient-name')} autoComplete="name" {...bind(name)} />
    <Field label="Contact number" name="contact" id={id('contact')} type="tel" autoComplete="tel" required {...bind('contact')} />
    <Field label="Street address" name="address" id={id('address')} multiline full autoComplete="street-address" required {...bind('address')} />
    <Field label="Landmark (optional)" name="landmark" id={id('landmark')} full {...bind('landmark')} />
    <Field label="City" name="city" id={id('city')} autoComplete="address-level2" required {...bind('city')} />
    <Field label="Postal code" name="pincode" id={id('pincode')} autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required {...bind('pincode')} />
    <Field label="State" name="state" id={id('state')} autoComplete="address-level1" required {...bind('state')} />
    <Field label="Address type" name="addressType" id={id('type')} options={[[ 'home', 'Home' ], [ 'office', 'Office' ], ...(pickup ? [[ 'warehouse', 'Warehouse' ]] : [])]} {...bind('addressType')} />
    {!pickup && <Field label="Delivery instructions (optional)" name="deliveryInstructions" id={id('instructions')} full multiline {...bind('deliveryInstructions')} />}
  </div>
}
