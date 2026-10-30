##################
# Floating point #
##################
# Loads two single-precision values, computes a + b and a * b with the F
# extension and prints them with print_float (a0 = 2, value in fa0).

.globl __start

.data
a: .float 1.5
b: .float 2.25

.rodata
sum_msg:  .asciz "a + b = "
prod_msg: .asciz "a * b = "

.text
__start:
  la t0, a
  flw ft0, 0(t0)    # ft0 = a
  la t0, b
  flw ft1, 0(t0)    # ft1 = b

  fadd.s ft2, ft0, ft1
  fmul.s ft3, ft0, ft1

  li a0, 4
  la a1, sum_msg
  ecall
  li a0, 2          # ecall 2: print the float in fa0
  fmv.s fa0, ft2
  ecall
  li a0, 11
  li a1, '\n'
  ecall

  li a0, 4
  la a1, prod_msg
  ecall
  li a0, 2
  fmv.s fa0, ft3
  ecall
  li a0, 11
  li a1, '\n'
  ecall

  li a0, 10
  ecall
