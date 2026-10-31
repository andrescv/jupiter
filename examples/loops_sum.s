###############
# Loops: sum  #
###############
# Reads n from the console and prints 1 + 2 + ... + n using a counted loop.

.globl __start

.rodata
prompt: .asciz "Enter n: "
result: .asciz "Sum 1..n = "

.text
__start:
  li a7, 4
  la a0, prompt
  ecall

  li a7, 5          # ecall 5: read an integer into a0
  ecall
  mv t0, a0         # t0 = n
  li t1, 0          # t1 = running sum
  li t2, 1          # t2 = i

loop:
  bgt t2, t0, done  # while i <= n
  add t1, t1, t2    #   sum += i
  addi t2, t2, 1    #   i++
  j loop

done:
  li a7, 4
  la a0, result
  ecall
  li a7, 1          # ecall 1: print integer in a0
  mv a0, t1
  ecall
  li a7, 11         # ecall 11: print character in a0
  li a0, '\n'
  ecall

  li a7, 10
  ecall
