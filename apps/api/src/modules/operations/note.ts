import { Matches } from 'class-validator'

export const NoContactDetails = () =>
  Matches(/^(?!.*(?:https?:\/\/|www\.|\S+@\S+|\d(?:[ .()-]*\d){7}))/is)
