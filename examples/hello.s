#################
# Hello, RISC-V #
#################
# Prints a string with the print_string environment call (a0 = 4) and exits.

.globl __start

.data
msg: .asciz "Hello, RISC-V!\n"

.text
__start:
  li a0, 4          # ecall 4: print the NUL-terminated string at a1
  la a1, msg
  ecall

  li a0, 10         # ecall 10: exit
  ecall
