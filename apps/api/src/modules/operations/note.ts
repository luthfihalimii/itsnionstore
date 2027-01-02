import { ValidateBy } from 'class-validator'

export const NoContactDetails = () =>
  ValidateBy({
    name: 'noContactDetails',
    validator: {
      validate(value: unknown) {
        if (typeof value !== 'string' || value.length > 300) return false
        const text = value.normalize('NFKC').replace(/\p{Cf}/gu, '')
        if (/https?:\/\/|www\.|\S+@\S+/i.test(text)) return false
        const rest = text.replace(
          /\bINV-[A-F0-9]{20}\b|\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/gi,
          '#',
        )
        return !/\p{Nd}(?:[\s.()-]*\p{Nd}){7}/u.test(rest)
      },
    },
  })
