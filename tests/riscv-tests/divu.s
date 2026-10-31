######################
#     divu TESTS     #
######################

.globl __start

.text

__start:

test01:
  li a1, 1
  li x1, 0x00000014
  li x2, 0x00000006
  divu x30, x1, x2
  li x29, 0x00000003
  bne x30, x29, fail

test02:
  li a1, 2
  li x1, 0xffffffec
  li x2, 0x00000006
  divu x30, x1, x2
  li x29, 0x2aaaaaa7
  bne x30, x29, fail

test03:
  li a1, 3
  li x1, 0x00000014
  li x2, 0xfffffffa
  divu x30, x1, x2
  li x29, 0x00000000
  bne x30, x29, fail

test04:
  li a1, 4
  li x1, 0xffffffec
  li x2, 0xfffffffa
  divu x30, x1, x2
  li x29, 0x00000000
  bne x30, x29, fail

test05:
  li a1, 5
  li x1, 0x80000000
  li x2, 0x00000001
  divu x30, x1, x2
  li x29, 0x80000000
  bne x30, x29, fail

test06:
  li a1, 6
  li x1, 0x80000000
  li x2, 0xffffffff
  divu x30, x1, x2
  li x29, 0x00000000
  bne x30, x29, fail

test07:
  li a1, 7
  li x1, 0x80000000
  li x2, 0x00000000
  divu x30, x1, x2
  li x29, 0xffffffff
  bne x30, x29, fail

test08:
  li a1, 8
  li x1, 0x00000001
  li x2, 0x00000000
  divu x30, x1, x2
  li x29, 0xffffffff
  bne x30, x29, fail

test09:
  li a1, 9
  li x1, 0x00000000
  li x2, 0x00000000
  divu x30, x1, x2
  li x29, 0xffffffff
  bne x30, x29, fail

success:
  li a7, 10
  ecall

fail:
  mv a0, a1         # exit code = failing test number
  li a7, 17
  ecall
