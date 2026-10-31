#################
# Hello, RISC-V #
#################
# Prints a string with the print_string environment call (a7 = 4) and exits.

.globl __start

.data
msg: .asciz "Hello, RISC-V!\n"

.text
__start:
  li a7, 4          # ecall 4: print the NUL-terminated string at a0
  la a0, msg
  ecall

  li a7, 10         # ecall 10: exit
  ecall
